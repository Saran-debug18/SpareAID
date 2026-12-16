-- Link SpareAid accounts to Supabase Auth users.
--
-- Additive and data-preserving:
--   - authUserId is nullable, so every existing User row stays valid.
--   - Supabase Auth owns passwords and sessions; no credential column is added.
--   - A HOLDER account must have a holderId, and a non-HOLDER account must not.
--     The existing preview Engineer row (role ENGINEER, holderId NULL) passes.

ALTER TABLE "User" ADD COLUMN "authUserId" UUID;

CREATE UNIQUE INDEX "User_authUserId_key" ON "User"("authUserId");

-- One Supabase Auth user maps to at most one User row through the unique
-- index above. One holder maps to at most one HOLDER account through the
-- existing unique index "User_holderId_key".
ALTER TABLE "User" ADD CONSTRAINT "User_holder_role_check"
  CHECK (
    ("role" = 'HOLDER' AND "holderId" IS NOT NULL)
    OR ("role" <> 'HOLDER' AND "holderId" IS NULL)
  );
