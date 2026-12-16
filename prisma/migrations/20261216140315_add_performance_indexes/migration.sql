-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_holderId_requestedAt_idx" ON "VerificationRequest"("holderId", "requestedAt");

-- CreateIndex
CREATE INDEX "VerificationRequest_requestId_requestedAt_idx" ON "VerificationRequest"("requestId", "requestedAt");
