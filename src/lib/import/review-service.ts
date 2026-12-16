import type { Prisma, PrismaClient } from "@prisma/client";
import { createInventoryItem, InventoryDuplicateError, InventoryHolderInactiveError, InventoryHolderNotFoundError } from "../inventory-service.ts";
import type { InventoryPayload } from "../inventory-shared.ts";
import {
  extractionFieldLabels,
  extractionFields,
  parseStoredExtractedData,
  storedExtractedSchema,
  type StoredExtractedData,
} from "../groq/schema.ts";
import { inventoryCreateSchema } from "../validation/inventory.ts";
import type { ImportRowEditInput } from "../validation/import.ts";
import { ImportApiError } from "./errors.ts";
import { parseStringArray, rawRowWarnings } from "./json.ts";
import { validateExtractedRow } from "./validation.ts";

export type ImportRowRecord = Prisma.InventoryImportRowGetPayload<{
  include: { reviewer: { select: { id: true; name: true; email: true } } };
}>;

const reviewerSelect = {
  select: { id: true, name: true, email: true },
} as const;

async function loadRowForReview(
  tx: Prisma.TransactionClient,
  params: { batchId: string; rowId: string; holderId: string },
) {
  const row = await tx.inventoryImportRow.findUnique({
    where: { id: params.rowId },
    include: {
      batch: { select: { id: true, holderId: true, status: true } },
      reviewer: reviewerSelect,
    },
  });
  if (!row || row.batchId !== params.batchId) {
    throw new ImportApiError(404, "NOT_FOUND", "The import row was not found.");
  }
  if (row.batch.holderId !== params.holderId) {
    throw new ImportApiError(
      403,
      "FORBIDDEN",
      "A holder can only view or review its own import batches.",
    );
  }
  return row;
}

function assertReviewableBatch(status: string) {
  if (status === "UPLOADED" || status === "PROCESSING") {
    throw new ImportApiError(
      409,
      "CONFLICT",
      "The import is still processing. Wait for AI extraction to finish.",
    );
  }
}

async function refreshBatchStatus(
  tx: Prisma.TransactionClient,
  batchId: string,
): Promise<void> {
  const batch = await tx.inventoryImportBatch.findUnique({
    where: { id: batchId },
    select: { status: true },
  });
  if (!batch) return;
  const pending = await tx.inventoryImportRow.count({
    where: { batchId, reviewStatus: "PENDING" },
  });
  const next =
    pending === 0
      ? "COMPLETED"
      : batch.status === "FAILED"
        ? "FAILED"
        : "REVIEW";
  if (next !== batch.status) {
    await tx.inventoryImportBatch.update({
      where: { id: batchId },
      data: { status: next },
    });
  }
}

function partKey(extracted: StoredExtractedData): string | null {
  if (!extracted.designation || !extracted.manufacturer || !extracted.condition) {
    return null;
  }
  return [
    extracted.designation.trim().replace(/\s+/g, " ").toUpperCase(),
    extracted.manufacturer.trim().toUpperCase(),
    extracted.condition,
  ].join("\u001f");
}

/**
 * Cross-row duplicate check inside one batch. A later row cannot be approved
 * while an earlier non-rejected row has the same designation, manufacturer and
 * condition. The inventory unique index is still the final guard.
 */
async function duplicateErrorForRow(
  tx: Prisma.TransactionClient,
  params: {
    batchId: string;
    rowId: string;
    rowNumber: number;
    extracted: StoredExtractedData;
  },
): Promise<string | null> {
  const key = partKey(params.extracted);
  if (!key) return null;
  const others = await tx.inventoryImportRow.findMany({
    where: {
      batchId: params.batchId,
      id: { not: params.rowId },
      reviewStatus: { not: "REJECTED" },
    },
    select: { rowNumber: true, reviewStatus: true, extractedData: true },
  });
  for (const other of others) {
    const extracted = parseStoredExtractedData(other.extractedData);
    if (!extracted || partKey(extracted) !== key) continue;
    if (other.reviewStatus === "APPROVED" || other.rowNumber < params.rowNumber) {
      return `Duplicate part in this import batch: row ${other.rowNumber} has the same designation, manufacturer and condition.`;
    }
  }
  return null;
}

function applyEdit(
  extracted: StoredExtractedData,
  patch: ImportRowEditInput,
): StoredExtractedData {
  const next: StoredExtractedData = {
    ...extracted,
    fieldBasis: { ...extracted.fieldBasis },
    aiFieldBasis: { ...extracted.aiFieldBasis },
    fieldConfidence: { ...extracted.fieldConfidence },
    aiWarnings: [...extracted.aiWarnings],
    editedFields: [...extracted.editedFields],
  };
  const record = next as unknown as Record<string, unknown>;
  const patchRecord = patch as Record<string, unknown>;

  for (const field of extractionFields) {
    if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
    const raw = patchRecord[field];
    const value = raw === undefined ? null : raw;
    record[field] = value;
    next.fieldBasis[field] = value === null ? "unknown" : "human";
    if (!next.editedFields.includes(field)) next.editedFields.push(field);
  }
  next.editedAt = new Date().toISOString();
  return next;
}

/** Edit one extracted row before it is approved or rejected. */
export async function updateImportRow(
  db: PrismaClient,
  params: {
    holderId: string;
    batchId: string;
    rowId: string;
    actorId: string;
    patch: ImportRowEditInput;
  },
): Promise<ImportRowRecord> {
  return db.$transaction(async (tx) => {
    const row = await loadRowForReview(tx, params);
    assertReviewableBatch(row.batch.status);
    if (row.reviewStatus !== "PENDING") {
      throw new ImportApiError(
        409,
        "CONFLICT",
        "This row was already approved or rejected, so it cannot be edited.",
      );
    }
    const extracted = parseStoredExtractedData(row.extractedData);
    if (!extracted) {
      throw new ImportApiError(
        409,
        "CONFLICT",
        "This row has no extracted data to edit. Wait for extraction or reject the row.",
      );
    }

    const next = applyEdit(extracted, params.patch);
    const parsed = storedExtractedSchema.safeParse(next);
    if (!parsed.success) {
      throw new ImportApiError(
        422,
        "VALIDATION_ERROR",
        "The request contains invalid fields.",
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }

    const validation = validateExtractedRow(
      parsed.data,
      rawRowWarnings(row.rawData),
    );
    const duplicateError = await duplicateErrorForRow(tx, {
      batchId: params.batchId,
      rowId: params.rowId,
      rowNumber: row.rowNumber,
      extracted: parsed.data,
    });
    const errors = duplicateError
      ? Array.from(new Set([...validation.errors, duplicateError]))
      : validation.errors;
    const validationStatus =
      errors.length > 0 ? "INVALID" : validation.warnings.length > 0 ? "WARNINGS" : "VALID";
    const updated = await tx.inventoryImportRow.update({
      where: { id: params.rowId },
      data: {
        extractedData: parsed.data as unknown as Prisma.InputJsonValue,
        validationStatus,
        validationErrors: errors as unknown as Prisma.InputJsonValue,
        validationWarnings: validation.warnings as unknown as Prisma.InputJsonValue,
      },
      include: { reviewer: reviewerSelect },
    });

    await tx.auditLog.create({
      data: {
        action: "inventory.import.row.edited",
        entityType: "InventoryImportRow",
        entityId: params.rowId,
        actorId: params.actorId,
        summary: `Import row ${row.rowNumber} edited during review for batch ${params.batchId}.`,
        metadata: {
          batchId: params.batchId,
          rowNumber: row.rowNumber,
          editedFields: parsed.data.editedFields,
        },
      },
    });

    return updated;
  });
}

export type ApproveImportRowResult = {
  row: ImportRowRecord;
  item: InventoryPayload;
};

/**
 * Approve one row inside one transaction: create the InventoryItem through the
 * shared inventory service, link it to the row, audit the approval, and update
 * the batch status. Any failure rolls the whole transaction back.
 */
export async function approveImportRow(
  db: PrismaClient,
  params: {
    holderId: string;
    batchId: string;
    rowId: string;
    actor: { id: string; name: string };
    confirmInferred?: boolean;
  },
): Promise<ApproveImportRowResult> {
  try {
    return await db.$transaction(async (tx) => {
      const row = await loadRowForReview(tx, params);
      assertReviewableBatch(row.batch.status);
      if (row.reviewStatus !== "PENDING") {
        throw new ImportApiError(
          409,
          "CONFLICT",
          "This row was already approved or rejected.",
        );
      }

      const extracted = parseStoredExtractedData(row.extractedData);
      if (!extracted) {
        throw new ImportApiError(
          422,
          "VALIDATION_ERROR",
          "This row has no extracted data. It cannot be approved.",
        );
      }

      const validation = validateExtractedRow(
        extracted,
        rawRowWarnings(row.rawData),
      );
      const duplicateError = await duplicateErrorForRow(tx, {
        batchId: params.batchId,
        rowId: params.rowId,
        rowNumber: row.rowNumber,
        extracted,
      });
      const allErrors = Array.from(
        new Set([
          ...parseStringArray(row.validationErrors),
          ...validation.errors,
          ...(duplicateError ? [duplicateError] : []),
        ]),
      );
      if (allErrors.length > 0) {
        throw new ImportApiError(
          422,
          "VALIDATION_ERROR",
          "This row has validation errors. Fix them before approval.",
          allErrors.map((message) => ({ path: "row", message })),
        );
      }

      const inferred = extractionFields.filter(
        (field) =>
          extracted[field] !== null &&
          extracted.fieldBasis[field] === "inferred",
      );
      if (inferred.length > 0 && params.confirmInferred !== true) {
        throw new ImportApiError(
          422,
          "VALIDATION_ERROR",
          "Confirm the inferred values or edit them before approval.",
          inferred.map((field) => ({
            path: field,
            message: `${extractionFieldLabels[field]} was inferred by AI. Confirm it or edit it.`,
          })),
        );
      }

      // Transform the extraction into the existing inventory-create contract.
      const inventoryInput = inventoryCreateSchema.safeParse({
        holderId: params.holderId,
        designation: extracted.designation,
        manufacturer: extracted.manufacturer,
        condition: extracted.condition,
        boreMm: extracted.boreMm ?? undefined,
        outerDiameterMm: extracted.outerDiameterMm ?? undefined,
        widthMm: extracted.widthMm ?? undefined,
        manufacturerPartNumber: extracted.manufacturerPartNumber ?? undefined,
        description: extracted.partDescription ?? undefined,
        binLocation: extracted.binLocation ?? undefined,
        // The holder approves a stock figure. It is recorded and confirmed,
        // but not marked physically verified (lastVerifiedAt stays null).
        recordedQuantity: extracted.quantity,
        confirmedQuantity: extracted.quantity,
        reservedQuantity: 0,
      });
      if (!inventoryInput.success) {
        throw new ImportApiError(
          422,
          "VALIDATION_ERROR",
          "The extracted fields do not form a valid inventory record.",
          inventoryInput.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        );
      }

      const fresh = await tx.inventoryImportRow.findUnique({
        where: { id: params.rowId },
        select: { reviewStatus: true, batchId: true },
      });
      if (!fresh || fresh.batchId !== params.batchId) {
        throw new ImportApiError(404, "NOT_FOUND", "The import row was not found.");
      }
      if (fresh.reviewStatus !== "PENDING") {
        throw new ImportApiError(
          409,
          "CONFLICT",
          "This row was already approved or rejected.",
        );
      }

      const item = await createInventoryItem(tx, {
        holderId: params.holderId,
        actor: params.actor,
        input: inventoryInput.data,
        source: {
          type: "import",
          batchId: params.batchId,
          rowId: params.rowId,
          provenance: extracted.fieldBasis,
          extra: {
            confirmInferred: params.confirmInferred === true,
            confidence: extracted.confidence,
            category: extracted.category,
            unit: extracted.unit,
            additionalSpecifications: extracted.additionalSpecifications,
          },
        },
      });

      const claimed = await tx.inventoryImportRow.updateMany({
        where: { id: params.rowId, reviewStatus: "PENDING" },
        data: {
          reviewStatus: "APPROVED",
          reviewerId: params.actor.id,
          reviewedAt: new Date(),
          rejectionReason: null,
          inventoryItemId: item.id,
        },
      });
      if (claimed.count !== 1) {
        throw new ImportApiError(
          409,
          "CONFLICT",
          "This row was already reviewed by another request.",
        );
      }

      await tx.auditLog.create({
        data: {
          action: "inventory.import.row.approved",
          entityType: "InventoryImportRow",
          entityId: params.rowId,
          actorId: params.actor.id,
          summary: `Import row ${row.rowNumber} approved and saved as inventory item ${item.designation}.`,
          metadata: {
            batchId: params.batchId,
            rowNumber: row.rowNumber,
            inventoryItemId: item.id,
            designation: item.designation,
            manufacturer: item.manufacturer,
            quantity: item.recordedQuantity,
            confirmInferred: params.confirmInferred === true,
            attributeProvenance: extracted.fieldBasis,
            aiAttributeProvenance: extracted.aiFieldBasis,
            category: extracted.category,
            additionalSpecifications: extracted.additionalSpecifications,
          },
        },
      });

      await refreshBatchStatus(tx, params.batchId);

      const finalRow = await tx.inventoryImportRow.findUniqueOrThrow({
        where: { id: params.rowId },
        include: { reviewer: reviewerSelect },
      });
      return { row: finalRow, item };
    });
  } catch (error) {
    if (error instanceof InventoryDuplicateError) {
      throw new ImportApiError(409, "CONFLICT", error.message);
    }
    if (
      error instanceof InventoryHolderInactiveError ||
      error instanceof InventoryHolderNotFoundError
    ) {
      throw new ImportApiError(409, "CONFLICT", error.message);
    }
    throw error;
  }
}

/** Reject one row. The row and its raw data stay available for inspection. */
export async function rejectImportRow(
  db: PrismaClient,
  params: {
    holderId: string;
    batchId: string;
    rowId: string;
    actorId: string;
    reason?: string;
  },
): Promise<ImportRowRecord> {
  return db.$transaction(async (tx) => {
    const row = await loadRowForReview(tx, params);
    assertReviewableBatch(row.batch.status);
    if (row.reviewStatus !== "PENDING") {
      throw new ImportApiError(
        409,
        "CONFLICT",
        "This row was already approved or rejected.",
      );
    }

    const reason = params.reason?.trim() ? params.reason.trim() : null;
    const updated = await tx.inventoryImportRow.update({
      where: { id: params.rowId },
      data: {
        reviewStatus: "REJECTED",
        reviewerId: params.actorId,
        reviewedAt: new Date(),
        rejectionReason: reason,
      },
      include: { reviewer: reviewerSelect },
    });

    await tx.auditLog.create({
      data: {
        action: "inventory.import.row.rejected",
        entityType: "InventoryImportRow",
        entityId: params.rowId,
        actorId: params.actorId,
        summary: `Import row ${row.rowNumber} rejected during review for batch ${params.batchId}.`,
        metadata: {
          batchId: params.batchId,
          rowNumber: row.rowNumber,
          reason,
        },
      },
    });

    await refreshBatchStatus(tx, params.batchId);
    return updated;
  });
}
