import { randomBytes } from "node:crypto";

export type ReferencePrefix = "SR" | "V" | "RSV";

/**
 * Create a public reference such as "SR-9F2C41AB".
 *
 * Demo references in the frontend (SR-2418, V-0912, RSV-0451) are fixed fixture
 * values and are not written to the database.
 */
export function createReference(prefix: ReferencePrefix): string {
  return `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;
}
