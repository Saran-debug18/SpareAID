-- AlterTable
ALTER TABLE "InventoryImportBatch" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "heartbeatAt" TIMESTAMP(3),
ADD COLUMN     "processingStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" VARCHAR(180) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "RateLimitBucket_windowStart_idx" ON "RateLimitBucket"("windowStart");

-- CreateIndex
CREATE INDEX "InventoryImportBatch_status_heartbeatAt_idx" ON "InventoryImportBatch"("status", "heartbeatAt");


-- Defensive data integrity constraints (0 existing violations verified before migration)
ALTER TABLE "InventoryImportBatch"
  ADD CONSTRAINT "InventoryImportBatch_counts_consistency_check"
  CHECK ("totalRows" >= 0 AND "processedRows" >= 0 AND "processedRows" <= "totalRows" AND "fileSize" > 0 AND "attempts" >= 0);

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_lifecycle_consistency_check"
  CHECK (
    ("status" <> 'ACTIVE'::"ReservationStatus" OR ("stockReleasedAt" IS NULL AND "completedAt" IS NULL))
    AND ("status" NOT IN ('EXPIRED'::"ReservationStatus", 'CANCELLED'::"ReservationStatus", 'RELEASED'::"ReservationStatus") OR "stockReleasedAt" IS NOT NULL)
  );

-- Phase 1: Deny-by-default PostgREST / Supabase RLS posture.
-- All SpareAid reads and writes run server-side through Prisma as owner/postgres.
ALTER TABLE "public"."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Holder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."InventoryItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."SpareRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."VerificationRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."VerificationResponse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."VerificationMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Reservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."InventoryImportBatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."InventoryImportRow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TelegramLinkToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TelegramAccountLink" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TelegramUpdate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TelegramOutbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."RateLimitBucket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."_prisma_migrations" ENABLE ROW LEVEL SECURITY;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;

DO $$
DECLARE
  role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', role_name);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM %I', role_name);
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', role_name);
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', role_name);
      END IF;
    END IF;
  END LOOP;
END $$;
