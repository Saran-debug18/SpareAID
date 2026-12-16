import type { Prisma, PrismaClient } from "@prisma/client";
import { getDb } from "../db.ts";
import {
  extractRowsWithGroq,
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
    await tx.inventoryImportBatch.update({
      where: { id: batchId },
      data: {
        status: "FAILED",
        errorMessage: message,
        completedAt: new Date(),
        ...(groqModel ? { groqModel } : {}),
      },
    });
  });
}

export async function processImportBatch(
  batchId: string,
  options: ProcessImportOptions = {},
): Promise<void> {
  const db = options.db ?? getDb();
  const extract = options.extract ?? extractRowsWithGroq;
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

  await db.inventoryImportBatch.update({
    where: { id: batchId },
    data: {
      status: "PROCESSING",
      errorMessage: null,
      groqModel: config.model,
      processedRows: 0,
    },
  });

  const rows = batch.rows;
  const chunkSize = limits.chunkSize;

  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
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
        rows.slice(offset).map((row) => row.id),
        config.model,
      );
      return;
    }

    const byId = new Map(extracted.map((row) => [row.rowId, row]));
    const updates: Prisma.PrismaPromise<unknown>[] = [];

    for (const row of chunk) {
      const ai = byId.get(row.id);
      if (!ai) {
        await markBatchFailed(
          db,
          batchId,
          "AI extraction did not return every row in the chunk. No rows in this chunk were accepted.",
          rows.slice(offset).map((entry) => entry.id),
          config.model,
        );
        return;
      }
      const stored = storedFromGroqRow(ai, config.model);
      const result = validateExtractedRow(stored, rawRowWarnings(row.rawData));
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

    await db.$transaction(updates);
    await db.inventoryImportBatch.update({
      where: { id: batchId },
      data: { processedRows: Math.min(rows.length, offset + chunk.length) },
    });
  }

  // Cross-row check: the same part and condition should not be approved twice
  // in one batch. The database unique index remains the final guard.
  const finished = await db.inventoryImportRow.findMany({
    where: { batchId },
    select: {
      id: true,
      rowNumber: true,
      extractedData: true,
      validationErrors: true,
    },
    orderBy: { rowNumber: "asc" },
  });

  const seen = new Map<string, number>();
  const duplicateUpdates: Prisma.PrismaPromise<unknown>[] = [];
  for (const row of finished) {
    const extracted = parseStoredExtractedData(row.extractedData);
    if (!extracted?.designation || !extracted.manufacturer || !extracted.condition) {
      continue;
    }
    const key = [
      extracted.designation.trim().replace(/\s+/g, " ").toUpperCase(),
      extracted.manufacturer.trim().toUpperCase(),
      extracted.condition,
    ].join("\u001f");
    const first = seen.get(key);
    if (first !== undefined) {
      const errors = parseStringArray(row.validationErrors);
      const message = `Duplicate part in this import batch: row ${first} has the same designation, manufacturer and condition.`;
      if (!errors.includes(message)) {
        errors.push(message);
        duplicateUpdates.push(
          db.inventoryImportRow.update({
            where: { id: row.id },
            data: {
              validationStatus: "INVALID",
              validationErrors: jsonArray(errors),
            },
          }),
        );
      }
    } else {
      seen.set(key, row.rowNumber);
    }
  }
  if (duplicateUpdates.length > 0) {
    await db.$transaction(duplicateUpdates);
  }

  await db.inventoryImportBatch.update({
    where: { id: batchId },
    data: {
      status: "REVIEW",
      processedRows: rows.length,
      errorMessage: null,
      completedAt: new Date(),
    },
  });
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
