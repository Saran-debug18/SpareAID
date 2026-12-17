-- CreateEnum
CREATE TYPE "VerificationChannel" AS ENUM ('IN_APP', 'TELEGRAM', 'SYSTEM');

-- CreateEnum
CREATE TYPE "VerificationMessageSenderRole" AS ENUM ('ENGINEER', 'HOLDER', 'ADMIN', 'COORDINATOR', 'SYSTEM');

-- CreateEnum
CREATE TYPE "VerificationMessageDirection" AS ENUM ('OUTBOUND', 'INBOUND', 'INTERNAL');

-- AlterTable
ALTER TABLE "VerificationResponse" ADD COLUMN     "responderUserId" TEXT,
ALTER COLUMN "source" SET DEFAULT 'in_app',
ALTER COLUMN "responderTelegramUserId" DROP NOT NULL,
ALTER COLUMN "responderTelegramChatId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "VerificationMessage" (
    "id" TEXT NOT NULL,
    "verificationRequestId" TEXT NOT NULL,
    "senderUserId" TEXT,
    "senderLabel" VARCHAR(160) NOT NULL,
    "senderRole" "VerificationMessageSenderRole" NOT NULL,
    "channel" "VerificationChannel" NOT NULL,
    "direction" "VerificationMessageDirection" NOT NULL DEFAULT 'INTERNAL',
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "deliveryStatus" VARCHAR(32),
    "externalMessageId" VARCHAR(64),
    "externalUpdateId" BIGINT,
    "externalChatId" VARCHAR(32),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerificationMessage_verificationRequestId_createdAt_idx" ON "VerificationMessage"("verificationRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationMessage_externalUpdateId_idx" ON "VerificationMessage"("externalUpdateId");

-- AddForeignKey
ALTER TABLE "VerificationResponse" ADD CONSTRAINT "VerificationResponse_responderUserId_fkey" FOREIGN KEY ("responderUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationMessage" ADD CONSTRAINT "VerificationMessage_verificationRequestId_fkey" FOREIGN KEY ("verificationRequestId") REFERENCES "VerificationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationMessage" ADD CONSTRAINT "VerificationMessage_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
