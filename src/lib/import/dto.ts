import {
  parseStoredExtractedData,
  type StoredExtractedData,
} from "../groq/schema.ts";
import { parseStringArray } from "./json.ts";

export type ImportBatchStatus = "UPLOADED" | "PROCESSING" | "REVIEW" | "COMPLETED" | "FAILED";
export type ImportRowValidationStatus = "PENDING" | "VALID" | "WARNINGS" | "INVALID";
export type ImportRowReviewStatus = "PENDING" | "APPROVED" | "REJECTED";

export type ImportBatchCounts = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  invalid: number;
  warnings: number;
  valid: number;
};

export const STALE_IMPORT_PROCESSING_MS = 120_000;

export function isImportBatchStale(
  batch: { status: string; heartbeatAt?: Date | null; updatedAt: Date },
  now: Date = new Date(),
): boolean {
  if (batch.status !== "PROCESSING") return false;
  const refTime = (batch.heartbeatAt ?? batch.updatedAt).getTime();
  return refTime + STALE_IMPORT_PROCESSING_MS <= now.getTime();
}

export type ImportBatchSummaryDto = {
  id: string;
  holderId: string;
  originalFilename: string;
  fileType: string;
  fileSize: number;
  status: ImportBatchStatus;
  headersDetected: boolean;
  totalRows: number;
  processedRows: number;
  groqModel: string | null;
  errorMessage: string | null;
  processingStartedAt: string | null;
  heartbeatAt: string | null;
  attempts: number;
  stale: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  uploadedBy: { id: string; name: string; email: string };
  counts: ImportBatchCounts;
};

export type ImportRowDto = {
  id: string;
  batchId: string;
  rowNumber: number;
  rawData: unknown;
  rawText: string;
  extractedData: StoredExtractedData | null;
  validationStatus: ImportRowValidationStatus;
  validationErrors: string[];
  validationWarnings: string[];
  reviewStatus: ImportRowReviewStatus;
  reviewer: { id: string; name: string; email: string } | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  inventoryItemId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ImportBatchDetailDto = ImportBatchSummaryDto & {
  rows: ImportRowDto[];
};

type BatchLike = {
  id: string;
  holderId: string;
  originalFilename: string;
  fileType: string;
  fileSize: number;
  status: string;
  headersDetected: boolean;
  totalRows: number;
  processedRows: number;
  groqModel: string | null;
  errorMessage: string | null;
  processingStartedAt?: Date | null;
  heartbeatAt?: Date | null;
  attempts?: number;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  uploadedBy: { id: string; name: string; email: string };
};

type RowLike = {
  id: string;
  batchId: string;
  rowNumber: number;
  rawData: unknown;
  rawText: string;
  extractedData: unknown;
  validationStatus: string;
  validationErrors: unknown;
  validationWarnings: unknown;
  reviewStatus: string;
  reviewer?: { id: string; name: string; email: string } | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  inventoryItemId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type RowStatusLike = {
  reviewStatus: string;
  validationStatus: string;
};

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export function countImportRows(rows: RowStatusLike[]): ImportBatchCounts {
  return {
    total: rows.length,
    pending: rows.filter((row) => row.reviewStatus === "PENDING").length,
    approved: rows.filter((row) => row.reviewStatus === "APPROVED").length,
    rejected: rows.filter((row) => row.reviewStatus === "REJECTED").length,
    invalid: rows.filter((row) => row.validationStatus === "INVALID").length,
    warnings: rows.filter((row) => row.validationStatus === "WARNINGS").length,
    valid: rows.filter((row) => row.validationStatus === "VALID").length,
  };
}

export function serializeImportRow(row: RowLike): ImportRowDto {
  return {
    id: row.id,
    batchId: row.batchId,
    rowNumber: row.rowNumber,
    rawData: row.rawData,
    rawText: row.rawText,
    extractedData: parseStoredExtractedData(row.extractedData),
    validationStatus: row.validationStatus as ImportRowValidationStatus,
    validationErrors: parseStringArray(row.validationErrors),
    validationWarnings: parseStringArray(row.validationWarnings),
    reviewStatus: row.reviewStatus as ImportRowReviewStatus,
    reviewer: row.reviewer ?? null,
    reviewedAt: iso(row.reviewedAt),
    rejectionReason: row.rejectionReason,
    inventoryItemId: row.inventoryItemId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeBatchSummary(
  batch: BatchLike,
  rows: RowStatusLike[],
): ImportBatchSummaryDto {
  return {
    id: batch.id,
    holderId: batch.holderId,
    originalFilename: batch.originalFilename,
    fileType: batch.fileType,
    fileSize: batch.fileSize,
    status: batch.status as ImportBatchStatus,
    headersDetected: batch.headersDetected,
    totalRows: batch.totalRows,
    processedRows: batch.processedRows,
    groqModel: batch.groqModel,
    errorMessage: batch.errorMessage,
    processingStartedAt: iso(batch.processingStartedAt ?? null),
    heartbeatAt: iso(batch.heartbeatAt ?? null),
    attempts: batch.attempts ?? 0,
    stale: isImportBatchStale(batch),
    createdAt: batch.createdAt.toISOString(),
    updatedAt: batch.updatedAt.toISOString(),
    completedAt: iso(batch.completedAt),
    uploadedBy: batch.uploadedBy,
    counts: countImportRows(rows),
  };
}

export function serializeBatchDetail(
  batch: BatchLike,
  rows: RowLike[],
): ImportBatchDetailDto {
  const serializedRows = rows.map(serializeImportRow);
  return {
    ...serializeBatchSummary(
      batch,
      rows.map((row) => ({
        reviewStatus: row.reviewStatus,
        validationStatus: row.validationStatus,
      })),
    ),
    totalRows: rows.length,
    rows: serializedRows,
  };
}
