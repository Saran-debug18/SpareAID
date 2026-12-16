/** Helpers for JSON columns stored on import rows. */

export function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/** Parser warnings live inside rawData.warnings; AI warnings are in extractedData. */
export function rawRowWarnings(rawData: unknown): string[] {
  if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) return [];
  return parseStringArray((rawData as Record<string, unknown>).warnings);
}
