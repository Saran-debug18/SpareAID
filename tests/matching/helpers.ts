import type { CrossReference, PartInput } from "../../src/lib/matching/index.ts";

/**
 * Shared fixtures for the matching tests.
 *
 * The dimensions below are standard catalogue dimensions for these sizes.
 * The cross-reference records are SYNTHETIC TEST DATA. They are not real
 * publications and must never be copied into the database.
 */

const DIMENSION_TABLE: Array<{ match: RegExp; dims: [number, number, number] }> = [
  { match: /^6305/, dims: [25, 62, 17] },
  { match: /^6206/, dims: [30, 62, 16] },
  { match: /^62\/22/, dims: [22, 50, 14] },
  { match: /^6222/, dims: [110, 200, 38] },
  { match: /^NU206/, dims: [30, 62, 16] },
  { match: /^MR205/, dims: [25, 52, 15] },
];

export function dimensionsFor(designation: string): [number, number, number] {
  const found = DIMENSION_TABLE.find((entry) => entry.match.test(designation));
  return found ? found.dims : [25, 52, 15];
}

/** A part with stated dimensions. Override a field to make it unknown. */
export function part(designation: string, overrides: Partial<PartInput> = {}): PartInput {
  const [boreMm, outerDiameterMm, widthMm] = dimensionsFor(designation);
  return { designation, boreMm, outerDiameterMm, widthMm, ...overrides };
}

/** A part with one dimension left unstated. */
export function partWithout(
  designation: string,
  field: keyof PartInput,
  overrides: Partial<PartInput> = {},
): PartInput {
  return part(designation, { [field]: null, ...overrides } as Partial<PartInput>);
}

/** Synthetic cross-reference fixture. Not a real source. */
export function crossReference(overrides: Partial<CrossReference> = {}): CrossReference {
  return {
    id: "XR-TEST-1",
    fromDesignation: "6205-2RS",
    toDesignation: "MR205-2RS",
    sourceName: "Synthetic test cross-reference table, p. 22",
    sourceUrl: "https://example.invalid/synthetic-xr-114",
    publishedBy: "Test Fixtures (not a real publisher)",
    retrievedAt: "2026-12-01",
    ...overrides,
  };
}

export const engineerApproval = {
  acknowledged: true,
  acknowledgedBy: "engineer@example.invalid",
  acknowledgedAt: "2026-12-14T09:30:00.000Z",
  note: "Accepted for the packing line only.",
} as const;
