/**
 * Normalize a part designation for storage and lookup.
 *
 * This is plain text handling, not matching logic. The matching engine stays
 * independent of Prisma and of this module.
 */
export function normalizeDesignation(value: string): string {
  return value.trim().replace(/\s+/g, " ").toUpperCase();
}
