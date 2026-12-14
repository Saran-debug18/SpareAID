import { z } from "zod";
import { normalizeDesignation } from "../normalize";

/**
 * A part designation. Letters, numbers, spaces, dots, slashes and dashes only.
 * Stored upper-case with collapsed whitespace.
 */
export const designationSchema = z
  .string()
  .trim()
  .min(3, "A designation needs at least 3 characters.")
  .max(120, "A designation can have at most 120 characters.")
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9 ./-]*$/,
    "Use letters, numbers, spaces, dots, slashes or dashes only.",
  )
  .transform(normalizeDesignation);

export const idSchema = z
  .string()
  .trim()
  .min(1, "An id is required.")
  .max(64, "An id can have at most 64 characters.");

export const codeSchema = z
  .string()
  .trim()
  .min(3, "A code needs at least 3 characters.")
  .max(32, "A code can have at most 32 characters.");

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type Pagination = z.infer<typeof paginationSchema>;

export function parsePagination(searchParams: URLSearchParams): Pagination {
  return paginationSchema.parse({
    page: searchParams.get("page") ?? undefined,
    pageSize: searchParams.get("pageSize") ?? undefined,
  });
}
