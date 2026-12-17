-- CreateEnum
CREATE TYPE "TelegramOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "VerificationMessage" ADD COLUMN     "externalReplyToId" VARCHAR(64);

-- AlterTable
ALTER TABLE "VerificationRequest" ADD COLUMN     "engineerReadAt" TIMESTAMP(3),
ADD COLUMN     "holderReadAt" TIMESTAMP(3),
ADD COLUMN     "lastMessageAt" TIMESTAMP(3),
ADD COLUMN     "lastMessageSenderRole" "VerificationMessageSenderRole";

-- CreateTable
CREATE TABLE "TelegramOutbox" (
    "id" TEXT NOT NULL,
    "verificationRequestId" TEXT NOT NULL,
    "verificationMessageId" TEXT,
    "holderId" TEXT NOT NULL,
    "chatId" VARCHAR(32) NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "TelegramOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "externalMessageId" VARCHAR(64),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelegramOutbox_verificationMessageId_key" ON "TelegramOutbox"("verificationMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramOutbox_idempotencyKey_key" ON "TelegramOutbox"("idempotencyKey");

-- CreateIndex
CREATE INDEX "TelegramOutbox_status_nextAttemptAt_idx" ON "TelegramOutbox"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "TelegramOutbox_verificationRequestId_createdAt_idx" ON "TelegramOutbox"("verificationRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramOutbox_holderId_status_idx" ON "TelegramOutbox"("holderId", "status");

-- CreateIndex
CREATE INDEX "VerificationMessage_externalMessageId_idx" ON "VerificationMessage"("externalMessageId");

-- CreateIndex
CREATE INDEX "VerificationMessage_externalChatId_externalMessageId_idx" ON "VerificationMessage"("externalChatId", "externalMessageId");

-- AddForeignKey
ALTER TABLE "TelegramOutbox" ADD CONSTRAINT "TelegramOutbox_verificationRequestId_fkey" FOREIGN KEY ("verificationRequestId") REFERENCES "VerificationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramOutbox" ADD CONSTRAINT "TelegramOutbox_verificationMessageId_fkey" FOREIGN KEY ("verificationMessageId") REFERENCES "VerificationMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramOutbox" ADD CONSTRAINT "TelegramOutbox_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "Holder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

