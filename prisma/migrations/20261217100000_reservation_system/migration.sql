-- Reservation system, stock accounting separation, and concurrency safety.
--
-- Additive and data-preserving:
--   - Adds CANCELLED to ReservationStatus while keeping RELEASED intact.
--   - Adds nullable InventoryItem.physicallyVerifiedQuantity. Existing rows are
--     backfilled ONLY where an explicit VerificationResponse establishes a
--     physical quantity check; lastVerifiedAt alone is NOT used to backfill.
--   - Adds Reservation lifecycle, idempotency, verification-basis, and audit
--     columns. Existing Reservation rows keep their status, quantities, and
--     holdMinutes; engineerId is added nullable, backfilled from
--     SpareRequest.requesterId, then constrained NOT NULL.
--   - Zero DROP/DELETE/TRUNCATE operations.

-- AlterEnum
ALTER TYPE "ReservationStatus" ADD VALUE 'CANCELLED';

-- AlterTable: InventoryItem
ALTER TABLE "InventoryItem"
  ADD COLUMN "physicallyVerifiedQuantity" INTEGER;

-- Backfill physicallyVerifiedQuantity ONLY from explicit physical verification responses.
UPDATE "InventoryItem" i
SET "physicallyVerifiedQuantity" = vr."verifiedQty"
FROM (
  SELECT DISTINCT ON ("inventoryItemId")
    "inventoryItemId",
    CASE
      WHEN "outcome" = 'UNAVAILABLE' THEN 0
      ELSE "confirmedQuantity"
    END AS "verifiedQty"
  FROM "VerificationResponse"
  WHERE "inventoryItemId" IS NOT NULL
    AND "outcome" IN ('CONFIRMED', 'PARTIALLY_AVAILABLE', 'UNAVAILABLE')
    AND ("outcome" = 'UNAVAILABLE' OR "confirmedQuantity" IS NOT NULL)
  ORDER BY "inventoryItemId", "respondedAt" DESC, "createdAt" DESC
) vr
WHERE i."id" = vr."inventoryItemId"
  AND i."physicallyVerifiedQuantity" IS NULL;

-- AlterTable: Reservation (engineerId added nullable first for safe backfill)
ALTER TABLE "Reservation"
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "cancelledById" TEXT,
  ADD COLUMN "completedById" TEXT,
  ADD COLUMN "engineerId" TEXT,
  ADD COLUMN "expiredAt" TIMESTAMP(3),
  ADD COLUMN "idempotencyKey" VARCHAR(128),
  ADD COLUMN "matchTier" VARCHAR(8),
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "physicallyVerifiedAtReservation" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "stockReleasedAt" TIMESTAMP(3),
  ADD COLUMN "stockVerificationBasis" VARCHAR(32) NOT NULL DEFAULT 'HOLDER_REPORTED',
  ADD COLUMN "t3Acknowledged" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "verificationRequestId" TEXT,
  ALTER COLUMN "holdMinutes" SET DEFAULT 30;

-- Backfill engineerId from the owning SpareRequest without changing existing meanings.
UPDATE "Reservation" r
SET "engineerId" = sr."requesterId"
FROM "SpareRequest" sr
WHERE r."requestId" = sr."id"
  AND r."engineerId" IS NULL;

-- Backfill lifecycle release markers for any pre-existing released/expired holds.
UPDATE "Reservation"
SET "expiredAt" = COALESCE("expiredAt", "expiresAt")
WHERE "status" = 'EXPIRED'::"ReservationStatus"
  AND "expiredAt" IS NULL;

UPDATE "Reservation"
SET "stockReleasedAt" = COALESCE("releasedAt", "updatedAt")
WHERE "status" IN ('EXPIRED'::"ReservationStatus", 'RELEASED'::"ReservationStatus")
  AND "stockReleasedAt" IS NULL;

ALTER TABLE "Reservation"
  ALTER COLUMN "engineerId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "Reservation_engineerId_status_createdAt_idx"
  ON "Reservation"("engineerId", "status", "createdAt");

CREATE INDEX "Reservation_holderId_status_createdAt_idx"
  ON "Reservation"("holderId", "status", "createdAt");

CREATE INDEX "Reservation_inventoryItemId_status_expiresAt_idx"
  ON "Reservation"("inventoryItemId", "status", "expiresAt");

CREATE UNIQUE INDEX "Reservation_engineerId_idempotencyKey_key"
  ON "Reservation"("engineerId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_engineerId_fkey"
  FOREIGN KEY ("engineerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_verificationRequestId_fkey"
  FOREIGN KEY ("verificationRequestId") REFERENCES "VerificationRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_cancelledById_fkey"
  FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_completedById_fkey"
  FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CheckConstraints
ALTER TABLE "InventoryItem"
  ADD CONSTRAINT "InventoryItem_physically_verified_nonnegative_check"
  CHECK ("physicallyVerifiedQuantity" IS NULL OR "physicallyVerifiedQuantity" >= 0);

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_match_tier_check"
  CHECK ("matchTier" IS NULL OR "matchTier" IN ('T1', 'T2', 'T3'));
