-- AlterTable
ALTER TABLE "TelegramUpdate" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "processingStartedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "TelegramUpdate_status_processingStartedAt_idx" ON "TelegramUpdate"("status", "processingStartedAt");
