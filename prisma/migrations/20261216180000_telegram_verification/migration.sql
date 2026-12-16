-- Telegram account linking and physical stock verification.
--
-- Additive and data-preserving: existing User, Holder, InventoryItem, request,
-- reservation, import and audit rows are not changed. The existing
-- VerificationRequest.confirmedCondition column changes from PartCondition to
-- VerificationCondition, which contains every PartCondition value plus DAMAGED
-- and UNKNOWN; existing values convert in place.

ALTER TYPE "VerificationStatus" ADD VALUE 'PARTIALLY_AVAILABLE';

CREATE TYPE "VerificationCondition" AS ENUM ('NEW', 'USED', 'REFURBISHED', 'DAMAGED', 'UNKNOWN');

CREATE TYPE "VerificationResponseOutcome" AS ENUM ('CONFIRMED', 'PARTIALLY_AVAILABLE', 'UNAVAILABLE', 'NEEDS_CLARIFICATION');

CREATE TYPE "TelegramNotificationStatus" AS ENUM ('NOT_SENT', 'SENT', 'FAILED');

CREATE TYPE "TelegramConversationStep" AS ENUM ('NONE', 'AWAITING_DESIGNATION', 'AWAITING_QUANTITY', 'AWAITING_CONDITION', 'AWAITING_NOTE');

CREATE TYPE "TelegramConversationAction" AS ENUM ('CONFIRM', 'PARTIAL');

-- Convert the existing nullable enum column without losing values.
ALTER TABLE "VerificationRequest"
  ALTER COLUMN "confirmedCondition" TYPE "VerificationCondition"
  USING (
    CASE
      WHEN "confirmedCondition" IS NULL THEN NULL
      ELSE "confirmedCondition"::text::"VerificationCondition"
    END
  );

ALTER TABLE "VerificationRequest"
  ADD COLUMN "notificationStatus" "TelegramNotificationStatus" NOT NULL DEFAULT 'NOT_SENT',
  ADD COLUMN "notificationAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "notificationMessageId" VARCHAR(64),
  ADD COLUMN "notificationChatId" VARCHAR(32),
  ADD COLUMN "notificationSentAt" TIMESTAMP(3),
  ADD COLUMN "notificationError" TEXT,
  ADD COLUMN "conversationStep" "TelegramConversationStep" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "conversationAction" "TelegramConversationAction",
  ADD COLUMN "draftDesignation" VARCHAR(120),
  ADD COLUMN "draftQuantity" INTEGER,
  ADD COLUMN "draftCondition" "VerificationCondition",
  ADD COLUMN "conversationUpdatedAt" TIMESTAMP(3);

CREATE INDEX "VerificationRequest_status_conversationStep_idx"
  ON "VerificationRequest"("status", "conversationStep");

CREATE TABLE "TelegramLinkToken" (
    "id" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedByChatId" VARCHAR(32),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramLinkToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TelegramAccountLink" (
    "id" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "telegramChatId" VARCHAR(32) NOT NULL,
    "telegramUserId" VARCHAR(32) NOT NULL,
    "telegramUsername" VARCHAR(64),
    "telegramDisplayName" VARCHAR(160),
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "linkedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramAccountLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TelegramUpdate" (
    "id" TEXT NOT NULL,
    "updateId" BIGINT NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "chatId" VARCHAR(32),
    "telegramUserId" VARCHAR(32),
    "status" VARCHAR(24) NOT NULL DEFAULT 'RECEIVED',
    "errorMessage" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "TelegramUpdate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VerificationResponse" (
    "id" TEXT NOT NULL,
    "verificationRequestId" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "inventoryItemId" TEXT,
    "telegramAccountLinkId" TEXT,
    "outcome" "VerificationResponseOutcome" NOT NULL,
    "confirmedDesignation" VARCHAR(120),
    "confirmedQuantity" INTEGER,
    "confirmedCondition" "VerificationCondition",
    "note" TEXT,
    "source" VARCHAR(32) NOT NULL DEFAULT 'telegram',
    "responderTelegramUserId" VARCHAR(32) NOT NULL,
    "responderTelegramChatId" VARCHAR(32) NOT NULL,
    "respondedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationResponse_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TelegramLinkToken_tokenHash_key" ON "TelegramLinkToken"("tokenHash");
CREATE INDEX "TelegramLinkToken_holderId_createdAt_idx" ON "TelegramLinkToken"("holderId", "createdAt");
CREATE INDEX "TelegramLinkToken_expiresAt_idx" ON "TelegramLinkToken"("expiresAt");

CREATE UNIQUE INDEX "TelegramAccountLink_holderId_key" ON "TelegramAccountLink"("holderId");
CREATE UNIQUE INDEX "TelegramAccountLink_telegramChatId_key" ON "TelegramAccountLink"("telegramChatId");
CREATE UNIQUE INDEX "TelegramAccountLink_telegramUserId_key" ON "TelegramAccountLink"("telegramUserId");

CREATE UNIQUE INDEX "TelegramUpdate_updateId_key" ON "TelegramUpdate"("updateId");
CREATE INDEX "TelegramUpdate_chatId_receivedAt_idx" ON "TelegramUpdate"("chatId", "receivedAt");
CREATE INDEX "TelegramUpdate_status_receivedAt_idx" ON "TelegramUpdate"("status", "receivedAt");

CREATE UNIQUE INDEX "VerificationResponse_verificationRequestId_key" ON "VerificationResponse"("verificationRequestId");
CREATE INDEX "VerificationResponse_holderId_respondedAt_idx" ON "VerificationResponse"("holderId", "respondedAt");
CREATE INDEX "VerificationResponse_inventoryItemId_idx" ON "VerificationResponse"("inventoryItemId");

ALTER TABLE "TelegramLinkToken" ADD CONSTRAINT "TelegramLinkToken_holderId_fkey"
  FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TelegramLinkToken" ADD CONSTRAINT "TelegramLinkToken_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TelegramAccountLink" ADD CONSTRAINT "TelegramAccountLink_holderId_fkey"
  FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TelegramAccountLink" ADD CONSTRAINT "TelegramAccountLink_linkedById_fkey"
  FOREIGN KEY ("linkedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "VerificationResponse" ADD CONSTRAINT "VerificationResponse_verificationRequestId_fkey"
  FOREIGN KEY ("verificationRequestId") REFERENCES "VerificationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VerificationResponse" ADD CONSTRAINT "VerificationResponse_holderId_fkey"
  FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VerificationResponse" ADD CONSTRAINT "VerificationResponse_inventoryItemId_fkey"
  FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VerificationResponse" ADD CONSTRAINT "VerificationResponse_telegramAccountLinkId_fkey"
  FOREIGN KEY ("telegramAccountLinkId") REFERENCES "TelegramAccountLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_notificationAttempts_nonnegative_check"
  CHECK ("notificationAttempts" >= 0);
ALTER TABLE "VerificationRequest" ADD CONSTRAINT "VerificationRequest_draftQuantity_nonnegative_check"
  CHECK ("draftQuantity" IS NULL OR "draftQuantity" >= 0);
