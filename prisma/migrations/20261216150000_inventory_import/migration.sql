-- Spreadsheet inventory import with AI extraction and human review.
--
-- Additive and data-preserving: existing User, Holder, InventoryItem, request,
-- reservation and audit rows are not modified. Approved rows point at the
-- InventoryItem they create through the existing inventory table.

CREATE TYPE "ImportBatchStatus" AS ENUM ('UPLOADED', 'PROCESSING', 'REVIEW', 'COMPLETED', 'FAILED');

CREATE TYPE "ImportRowValidationStatus" AS ENUM ('PENDING', 'VALID', 'WARNINGS', 'INVALID');

CREATE TYPE "ImportRowReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "InventoryImportBatch" (
    "id" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "originalFilename" VARCHAR(255) NOT NULL,
    "fileType" VARCHAR(10) NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fileSha256" VARCHAR(64) NOT NULL,
    "status" "ImportBatchStatus" NOT NULL DEFAULT 'UPLOADED',
    "headersDetected" BOOLEAN NOT NULL DEFAULT true,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "groqModel" VARCHAR(120),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "InventoryImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InventoryImportRow" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "rawData" JSONB NOT NULL,
    "rawText" TEXT NOT NULL,
    "extractedData" JSONB,
    "validationStatus" "ImportRowValidationStatus" NOT NULL DEFAULT 'PENDING',
    "validationErrors" JSONB,
    "validationWarnings" JSONB,
    "reviewStatus" "ImportRowReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "inventoryItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryImportRow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InventoryImportBatch_holderId_createdAt_idx" ON "InventoryImportBatch"("holderId", "createdAt");

CREATE INDEX "InventoryImportBatch_uploadedById_createdAt_idx" ON "InventoryImportBatch"("uploadedById", "createdAt");

CREATE INDEX "InventoryImportBatch_holderId_fileSha256_idx" ON "InventoryImportBatch"("holderId", "fileSha256");

CREATE INDEX "InventoryImportBatch_status_idx" ON "InventoryImportBatch"("status");

CREATE UNIQUE INDEX "InventoryImportRow_inventoryItemId_key" ON "InventoryImportRow"("inventoryItemId");

CREATE UNIQUE INDEX "InventoryImportRow_batchId_rowNumber_key" ON "InventoryImportRow"("batchId", "rowNumber");

CREATE INDEX "InventoryImportRow_batchId_reviewStatus_idx" ON "InventoryImportRow"("batchId", "reviewStatus");

CREATE INDEX "InventoryImportRow_reviewerId_idx" ON "InventoryImportRow"("reviewerId");

ALTER TABLE "InventoryImportBatch" ADD CONSTRAINT "InventoryImportBatch_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryImportBatch" ADD CONSTRAINT "InventoryImportBatch_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InventoryImportRow" ADD CONSTRAINT "InventoryImportRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryImportRow" ADD CONSTRAINT "InventoryImportRow_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "InventoryImportRow" ADD CONSTRAINT "InventoryImportRow_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
