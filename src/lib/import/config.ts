/** Server-side limits for inventory spreadsheet imports. */

export const IMPORT_MAX_JSON_BODY_BYTES = 64 * 1024;
export const IMPORT_MAX_MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

function positiveInt(value: string | undefined, fallback: number, max: number): number {
  if (!value || !value.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(Math.floor(parsed), max);
}

export type ImportLimits = {
  maxBytes: number;
  maxRows: number;
  chunkSize: number;
};

export function getImportLimits(
  env: Record<string, string | undefined> = process.env,
): ImportLimits {
  const maxMb = positiveInt(env.INVENTORY_IMPORT_MAX_MB, 5, 50);
  return {
    maxBytes: maxMb * 1024 * 1024,
    maxRows: positiveInt(env.INVENTORY_IMPORT_MAX_ROWS, 200, 1000),
    chunkSize: positiveInt(env.INVENTORY_IMPORT_CHUNK_SIZE, 10, 25),
  };
}

export const IMPORT_ACCEPTED_EXTENSIONS = [".xlsx", ".csv"] as const;
