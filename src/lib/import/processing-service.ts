import type { Prisma, PrismaClient } from "@prisma/client";
import { DEFAULT_TX_OPTIONS, getDb } from "../db.ts";
import {
  extractRowsWithGroq,
  extractRowsWithGroqWithRetry,
  GroqRateLimitError,
  GroqTimeoutError,
  GroqMalformedResponseError,
  GroqApiError,
  safeGroqErrorMessage,
  type GroqInputRow,
} from "../groq/client.ts";
import { getGroqConfig, type GroqConfig } from "../groq/config.ts";
import { parseStoredExtractedData, storedFromGroqRow } from "../groq/schema.ts";
import { getImportLimits } from "./config.ts";
import { STALE_IMPORT_PROCESSING_MS } from "./dto.ts";
import { parseStringArray, rawRowWarnings } from "./json.ts";
import { validateExtractedRow } from "./validation.ts";

/**
 * Background processing for an uploaded batch.
 *
 * The upload route creates the batch and rows, returns at once, and starts this
 * function without awaiting it. Rows are sent to Groq in small chunks. A
 * failure marks the batch FAILED and the remaining rows INVALID with a safe
 * message. No extracted data is invented on failure.
 */

export type ProcessImportOptions = {
  db?: PrismaClient;
  config?: GroqConfig;
  extract?: typeof extractRowsWithGroq;
  fetchImpl?: typeof fetch;
};

function jsonArray(values: string[]): Prisma.InputJsonValue {
  return values as unknown as Prisma.InputJsonValue;
}

async function markBatchFailed(
  db: PrismaClient,
  batchId: string,
  message: string,
  rowIds: string[],
  groqModel?: string,
) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    if (rowIds.length > 0) {
      await tx.inventoryImportRow.updateMany({
        where: { id: { in: rowIds }, reviewStatus: "PENDING" },
        data: {
          validationStatus: "INVALID",
          validationErrors: jsonArray([message]),
        },
      });
    }
    const batch = await tx.inventoryImportBatch.update({
      where: { id: batchId },
      data: {
        status: "FAILED",
        errorMessage: message,
        heartbeatAt: null,
        completedAt: now,
        ...(groqModel ? { groqModel } : {}),
      },
      select: { id: true, holderId: true, originalFilename: true, processedRows: true, totalRows: true },
    });
    await tx.auditLog.create({
      data: {
        action: "inventory.import.failed",
        entityType: "InventoryImportBatch",
        entityId: batch.id,
        actorId: null,
        summary: `Inventory import ${batch.originalFilename} failed during extraction (${batch.processedRows}/${batch.totalRows} rows processed).`,
        metadata: {
          holderId: batch.holderId,
          errorMessage: message,
          processedRows: batch.processedRows,
          totalRows: batch.totalRows,
        },
      },
    });
  }, DEFAULT_TX_OPTIONS);
}

/**
 * Mark a PROCESSING batch as FAILED if its heartbeat has expired without progress,
 * enabling either retrying in-place (preserving already-extracted rows) or re-uploading.
 */
export async function recoverStaleImportBatch(
  db: PrismaClient,
  batchId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const cutoff = new Date(now.getTime() - STALE_IMPORT_PROCESSING_MS);
  const candidate = await db.inventoryImportBatch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      status: true,
      heartbeatAt: true,
      updatedAt: true,
      rows: {
        select: { id: true, extractedData: true },
      },
    },
  });
  if (!candidate || candidate.status !== "PROCESSING") return false;
  const lastBeat = candidate.heartbeatAt ?? candidate.updatedAt;
  if (lastBeat.getTime() > cutoff.getTime()) return false;

  const remainingIds = candidate.rows
    .filter((r) => parseStoredExtractedData(r.extractedData) === null)
    .map((r) => r.id);

  await markBatchFailed(
    db,
    batchId,
    "AI extraction stopped before completion (stale processing heartbeat). Click Retry extraction to resume remaining rows.",
    remainingIds,
  );
  return true;
}

export async function processImportBatch(
  batchId: string,
  options: ProcessImportOptions = {},
): Promise<void> {
  const db = options.db ?? getDb();
  const extract = options.extract ?? extractRowsWithGroqWithRetry;
  const limits = getImportLimits();

  const batch = await db.inventoryImportBatch.findUnique({
    where: { id: batchId },
    include: { rows: { orderBy: { rowNumber: "asc" } } },
  });
  if (!batch) return;

  let config: GroqConfig;
  try {
    config = options.config ?? getGroqConfig();
  } catch (error) {
    const message = safeGroqErrorMessage(error);
    await markBatchFailed(
      db,
      batchId,
      message,
      batch.rows.map((row) => row.id),
    );
    return;
  }

  if (batch.rows.length === 0) {
    await markBatchFailed(db, batchId, "The import has no rows to extract.", []);
    return;
  }

  const startNow = new Date();
  const rows = batch.rows;

  // Separate already-extracted rows (for resumable retries) from pending rows.
  const extractedRows: {
    id: string;
    rowNumber: number;
    stored: ReturnType<typeof storedFromGroqRow>;
    errors: string[];
  }[] = [];
  const pendingRows: typeof rows = [];

  for (const row of rows) {
    const existing = parseStoredExtractedData(row.extractedData);
    if (existing) {
      extractedRows.push({
        id: row.id,
        rowNumber: row.rowNumber,
        stored: existing,
        errors: parseStringArray(row.validationErrors),
      });
    } else {
      pendingRows.push(row);
    }
  }

  await db.inventoryImportBatch.update({
    where: { id: batchId },
    data: {
      status: "PROCESSING",
      errorMessage: null,
      groqModel: config.model,
      processingStartedAt: batch.processingStartedAt ?? startNow,
      heartbeatAt: startNow,
      attempts: { increment: 1 },
      processedRows: extractedRows.length,
    },
  });

  const chunkSize = limits.chunkSize;
  const totalChunks = pendingRows.length === 0 ? 1 : Math.ceil(pendingRows.length / chunkSize);

  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
    const offset = chunkIdx * chunkSize;
    const chunk = pendingRows.slice(offset, offset + chunkSize);
    const isLastChunk = chunkIdx === totalChunks - 1;
    const updates: Prisma.PrismaPromise<unknown>[] = [];

    if (chunk.length > 0) {
      const inputs: GroqInputRow[] = chunk.map((row) => ({
        rowId: row.id,
        rowNumber: row.rowNumber,
        rawText: row.rawText,
        rawData: row.rawData,
      }));

      let extracted;
      try {
        extracted = await extract(inputs, {
          config,
          ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
        });
      } catch (error) {
        if (
          !(error instanceof GroqRateLimitError) &&
          !(error instanceof GroqTimeoutError) &&
          !(error instanceof GroqMalformedResponseError) &&
          !(error instanceof GroqApiError)
        ) {
          console.error(
            "[import] unexpected extraction error:",
            error instanceof Error ? error.name : "UnknownError",
          );
        }
        const message = safeGroqErrorMessage(error);
        await markBatchFailed(
          db,
          batchId,
          message,
          pendingRows.slice(offset).map((row) => row.id),
          config.model,
        );
        return;
      }

      const byId = new Map(extracted.map((row) => [row.rowId, row]));

      for (const row of chunk) {
        const ai = byId.get(row.id);
        if (!ai) {
          await markBatchFailed(
            db,
            batchId,
            "AI extraction did not return every row in the chunk. No rows in this chunk were accepted.",
            pendingRows.slice(offset).map((entry) => entry.id),
            config.model,
          );
          return;
        }
        const stored = storedFromGroqRow(ai, config.model);
        const result = validateExtractedRow(stored, rawRowWarnings(row.rawData));
        extractedRows.push({
          id: row.id,
          rowNumber: row.rowNumber,
          stored,
          errors: [...result.errors],
        });
        updates.push(
          db.inventoryImportRow.update({
            where: { id: row.id },
            data: {
              extractedData: stored as unknown as Prisma.InputJsonValue,
              validationStatus: result.validationStatus,
              validationErrors: jsonArray(result.errors),
              validationWarnings: jsonArray(result.warnings),
            },
          }),
        );
      }
    }

    if (!isLastChunk) {
      const processedCount = Math.min(rows.length, extractedRows.length);
      updates.push(
        db.inventoryImportBatch.update({
          where: { id: batchId },
          data: {
            processedRows: processedCount,
            heartbeatAt: new Date(),
          },
        }),
      );
      await db.$transaction(updates);
    } else {
      // Cross-row duplicate check across ALL extracted rows (resumed + newly processed).
      const ordered = [...extractedRows].sort((a, b) => a.rowNumber - b.rowNumber);
      const seen = new Map<string, number>();
      for (const row of ordered) {
        const extractedRow = row.stored;
        if (
          !extractedRow.designation ||
          !extractedRow.manufacturer ||
          !extractedRow.condition
        ) {
          continue;
        }
        const key = [
          extractedRow.designation.trim().replace(/\s+/g, " ").toUpperCase(),
          extractedRow.manufacturer.trim().toUpperCase(),
          extractedRow.condition,
        ].join("\u001f");
        const first = seen.get(key);
        if (first !== undefined) {
          const message = `Duplicate part in this import batch: row ${first} has the same designation, manufacturer and condition.`;
          if (!row.errors.includes(message)) {
            row.errors.push(message);
            updates.push(
              db.inventoryImportRow.update({
                where: { id: row.id },
                data: {
                  validationStatus: "INVALID",
                  validationErrors: jsonArray(row.errors),
                },
              }),
            );
          }
        } else {
          seen.set(key, row.rowNumber);
        }
      }

      const completedAt = new Date();
      updates.push(
        db.inventoryImportBatch.update({
          where: { id: batchId },
          data: {
            status: "REVIEW",
            processedRows: rows.length,
            errorMessage: null,
            heartbeatAt: null,
            completedAt,
          },
        }),
        db.auditLog.create({
          data: {
            action: "inventory.import.completed",
            entityType: "InventoryImportBatch",
            entityId: batchId,
            actorId: null,
            summary: `Inventory import ${batch.originalFilename} finished AI extraction (${rows.length} rows ready for review).`,
            metadata: {
              holderId: batch.holderId,
              totalRows: rows.length,
              groqModel: config.model,
            },
          },
        }),
      );
      await db.$transaction(updates);
    }
  }
}

/**
 * Start processing without blocking the HTTP response. Unexpected failures are
 * logged by error name only and turn the batch into a FAILED state.
 */
export async function runImportProcessing(batchId: string): Promise<void> {
  try {
    await processImportBatch(batchId);
  } catch (error) {
    console.error(
      "[import] batch processing failed:",
      error instanceof Error ? error.name : "UnknownError",
    );
    try {
      const db = getDb();
      const rows = await db.inventoryImportRow.findMany({
        where: { batchId },
        select: { id: true, extractedData: true },
      });
      const failedIds = rows
        .filter((row) => parseStoredExtractedData(row.extractedData) === null)
        .map((row) => row.id);
      await markBatchFailed(
        db,
        batchId,
        "AI extraction failed before review could start. No rows were approved.",
        failedIds,
      );
    } catch {
      // Nothing else can be done safely here. The batch stays PROCESSING and
      // the UI shows a retry/error state rather than fake rows.
    }
  }
}
