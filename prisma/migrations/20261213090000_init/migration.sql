-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ENGINEER', 'HOLDER', 'COORDINATOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "PartCondition" AS ENUM ('NEW', 'USED', 'REFURBISHED');

-- CreateEnum
CREATE TYPE "RequestUrgency" AS ENUM ('LINE_STOPPED', 'PLANNED_MAINTENANCE', 'STOCK_TOP_UP');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('DRAFT', 'SOURCING', 'VERIFYING', 'RESERVED', 'FULFILLED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'UNAVAILABLE', 'NEEDS_CLARIFICATION', 'REJECTED', 'TIMED_OUT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'EXPIRED', 'RELEASED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'ENGINEER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "holderId" TEXT,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Holder" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "contactName" VARCHAR(120),
    "contactEmail" VARCHAR(320),
    "phone" VARCHAR(40),
    "area" VARCHAR(160),
    "city" VARCHAR(120),
    "country" VARCHAR(2),
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Holder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryItem" (
    "id" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "designation" VARCHAR(120) NOT NULL,
    "normalizedDesignation" VARCHAR(120) NOT NULL,
    "manufacturer" VARCHAR(160) NOT NULL,
    "manufacturerPartNumber" VARCHAR(120),
    "description" TEXT,
    "condition" "PartCondition" NOT NULL DEFAULT 'NEW',
    "binLocation" VARCHAR(60),
    "recordedQuantity" INTEGER NOT NULL DEFAULT 0,
    "confirmedQuantity" INTEGER NOT NULL DEFAULT 0,
    "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastVerifiedAt" TIMESTAMP(3),
    "lastVerifiedBy" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpareRequest" (
    "id" TEXT NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "requesterId" TEXT NOT NULL,
    "designation" VARCHAR(120) NOT NULL,
    "normalizedDesignation" VARCHAR(120) NOT NULL,
    "manufacturer" VARCHAR(160),
    "quantity" INTEGER NOT NULL,
    "urgency" "RequestUrgency" NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'SOURCING',
    "machineLine" VARCHAR(160),
    "notes" TEXT,
    "neededBy" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpareRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationRequest" (
    "id" TEXT NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "requestId" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "inventoryItemId" TEXT,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "requestedQuantity" INTEGER NOT NULL,
    "confirmedDesignation" VARCHAR(120),
    "confirmedQuantity" INTEGER,
    "confirmedCondition" "PartCondition",
    "responseNote" TEXT,
    "responseSource" VARCHAR(40),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "requestId" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "holdMinutes" INTEGER NOT NULL DEFAULT 240,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "entityType" VARCHAR(60) NOT NULL,
    "entityId" VARCHAR(64) NOT NULL,
    "actorId" TEXT,
    "summary" VARCHAR(300) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_holderId_key" ON "User"("holderId");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE UNIQUE INDEX "Holder_code_key" ON "Holder"("code");

-- CreateIndex
CREATE INDEX "Holder_active_country_idx" ON "Holder"("active", "country");

-- CreateIndex
CREATE INDEX "Holder_city_idx" ON "Holder"("city");

-- CreateIndex
CREATE INDEX "InventoryItem_normalizedDesignation_idx" ON "InventoryItem"("normalizedDesignation");

-- CreateIndex
CREATE INDEX "InventoryItem_holderId_updatedAt_idx" ON "InventoryItem"("holderId", "updatedAt");

-- CreateIndex
CREATE INDEX "InventoryItem_lastVerifiedAt_idx" ON "InventoryItem"("lastVerifiedAt");

-- CreateIndex
CREATE INDEX "InventoryItem_condition_idx" ON "InventoryItem"("condition");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItem_holderId_normalizedDesignation_manufacturer_c_key" ON "InventoryItem"("holderId", "normalizedDesignation", "manufacturer", "condition");

-- CreateIndex
CREATE UNIQUE INDEX "SpareRequest_reference_key" ON "SpareRequest"("reference");

-- CreateIndex
CREATE INDEX "SpareRequest_status_createdAt_idx" ON "SpareRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SpareRequest_requesterId_createdAt_idx" ON "SpareRequest"("requesterId", "createdAt");

-- CreateIndex
CREATE INDEX "SpareRequest_normalizedDesignation_idx" ON "SpareRequest"("normalizedDesignation");

-- CreateIndex
CREATE INDEX "SpareRequest_urgency_status_idx" ON "SpareRequest"("urgency", "status");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationRequest_reference_key" ON "VerificationRequest"("reference");

-- CreateIndex
CREATE INDEX "VerificationRequest_status_expiresAt_idx" ON "VerificationRequest"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_holderId_createdAt_idx" ON "VerificationRequest"("holderId", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_inventoryItemId_idx" ON "VerificationRequest"("inventoryItemId");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationRequest_requestId_holderId_key" ON "VerificationRequest"("requestId", "holderId");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_reference_key" ON "Reservation"("reference");

-- CreateIndex
CREATE INDEX "Reservation_status_expiresAt_idx" ON "Reservation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Reservation_requestId_idx" ON "Reservation"("requestId");

-- CreateIndex
CREATE INDEX "Reservation_inventoryItemId_status_idx" ON "Reservation"("inventoryItemId", "status");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpareRequest" ADD CONSTRAINT "SpareRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "SpareRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "SpareRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data integrity rules that the Prisma schema cannot express.
-- These are enforced by PostgreSQL only; keep them in sync with the API checks.
ALTER TABLE "Holder" ADD CONSTRAINT "Holder_country_format_check"
    CHECK ("country" IS NULL OR "country" ~ '^[A-Z]{2}$');
ALTER TABLE "Holder" ADD CONSTRAINT "Holder_latitude_range_check"
    CHECK ("latitude" IS NULL OR ("latitude" >= -90 AND "latitude" <= 90));
ALTER TABLE "Holder" ADD CONSTRAINT "Holder_longitude_range_check"
    CHECK ("longitude" IS NULL OR ("longitude" >= -180 AND "longitude" <= 180));

ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_quantities_nonnegative_check"
    CHECK ("recordedQuantity" >= 0 AND "confirmedQuantity" >= 0 AND "reservedQuantity" >= 0);
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_reserved_lte_confirmed_check"
    CHECK ("reservedQuantity" <= "confirmedQuantity");

ALTER TABLE "SpareRequest" ADD CONSTRAINT "SpareRequest_quantity_positive_check"
    CHECK ("quantity" > 0);

ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_quantities_check"
    CHECK ("requestedQuantity" > 0 AND ("confirmedQuantity" IS NULL OR "confirmedQuantity" >= 0));

ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_quantity_positive_check"
    CHECK ("quantity" > 0);
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_hold_minutes_positive_check"
    CHECK ("holdMinutes" > 0);
