import type { ParsedDesignation } from "./types.ts";

/**
 * Boundary dimensions.
 *
 * A designation can establish a bore diameter. It cannot establish the outer
 * diameter or the width: those come from the dimension series tables in a
 * catalogue. This module separates the two sources and never guesses.
 */

export type DimensionField = "boreMm" | "outerDiameterMm" | "widthMm";

/**
 * `stated on the record`   the caller gave the value.
 * `derived from the designation` a written rule in this file gives the value.
 * `not stated`             no stated value and no rule gives one.
 */
export type DimensionSource =
  | "stated on the record"
  | "derived from the designation"
  | "not stated";

export type ResolvedDimension = {
  field: DimensionField;
  value: number | null;
  source: DimensionSource;
  /** True when the record states a bore that the designation does not agree with. */
  contradictsDesignation: boolean;
  /** Short explanation. Never invents a value. */
  note: string;
};

/** Bore codes 00 to 03 have their own millimetre values. */
const BORE_CODE_MM: Record<string, number> = {
  "00": 10,
  "01": 12,
  "02": 15,
  "03": 17,
};

const LABELS: Record<DimensionField, string> = {
  boreMm: "Bore",
  outerDiameterMm: "Outer diameter",
  widthMm: "Width",
};

export const DIMENSION_FIELDS: ReadonlyArray<{ field: DimensionField; label: string }> = [
  { field: "boreMm", label: "Bore (mm)" },
  { field: "outerDiameterMm", label: "Outer diameter (mm)" },
  { field: "widthMm", label: "Width (mm)" },
];

/**
 * Bore from a metric designation.
 *
 * Rules, in this order:
 * 1. A slash bore code gives the bore directly: `62/22` gives 22 mm.
 * 2. Bore code 00, 01, 02 or 03 gives 10, 12, 15 or 17 mm.
 * 3. Bore code 04 to 95 gives 5 mm per code: `6205` gives 25 mm.
 * 4. Anything else is not established.
 *
 * The rule needs at least three digits after the prefix. A two-digit base
 * alone (`62`) is not a bore code, so the bore stays unknown.
 *
 * Outer diameter and width are not computed here. They are not a function of
 * the digits; they need the dimension series tables.
 */
export function boreFromDesignation(parsed: ParsedDesignation): {
  value: number | null;
  note: string;
} {
  if (!parsed.ok) {
    return { value: null, note: "the designation was not parsed" };
  }

  if (parsed.boreCode !== null) {
    const code = Number(parsed.boreCode);
    if (Number.isFinite(code) && code > 0) {
      return {
        value: code,
        note: `bore code /${parsed.boreCode} in the designation gives ${code} mm`,
      };
    }
    return { value: null, note: "the slash bore code is not a number" };
  }

  const digits = parsed.digits;
  if (!digits || digits.length < 3) {
    return {
      value: null,
      note: "the designation has no bore code, so the bore is not established",
    };
  }

  const code = digits.slice(-2);
  const fixed = BORE_CODE_MM[code];
  if (fixed !== undefined) {
    return { value: fixed, note: `bore code ${code} gives ${fixed} mm` };
  }

  const numeric = Number(code);
  if (!Number.isFinite(numeric) || numeric < 4) {
    return { value: null, note: `bore code ${code} is not in the standard series` };
  }
  if (numeric >= 96) {
    return {
      value: null,
      note: `bore code ${code} is outside the standard series 04 to 95, so the bore is not established`,
    };
  }

  return { value: numeric * 5, note: `bore code ${code} gives ${numeric * 5} mm (5 mm per code)` };
}

/** Read one dimension from a stated value and, for the bore only, the designation. */
export function resolveDimension(
  field: DimensionField,
  stated: number | null | undefined,
  parsed: ParsedDesignation,
): ResolvedDimension {
  const statedValue =
    typeof stated === "number" && Number.isFinite(stated) ? stated : null;

  if (field === "boreMm") {
    const derived = boreFromDesignation(parsed);

    if (statedValue !== null) {
      const contradicts = derived.value !== null && Math.abs(derived.value - statedValue) > 1e-6;
      return {
        field,
        value: statedValue,
        source: "stated on the record",
        contradictsDesignation: contradicts,
        note: contradicts
          ? `bore stated as ${statedValue} mm, but the designation gives ${derived.value} mm (${derived.note})`
          : `bore stated as ${statedValue} mm on the record`,
      };
    }

    if (derived.value !== null) {
      return {
        field,
        value: derived.value,
        source: "derived from the designation",
        contradictsDesignation: false,
        note: derived.note,
      };
    }

    return {
      field,
      value: null,
      source: "not stated",
      contradictsDesignation: false,
      note: derived.note,
    };
  }

  if (statedValue !== null) {
    return {
      field,
      value: statedValue,
      source: "stated on the record",
      contradictsDesignation: false,
      note: `${LABELS[field]} stated on the record`,
    };
  }

  return {
    field,
    value: null,
    source: "not stated",
    contradictsDesignation: false,
    note: `${LABELS[field]} is not established by a bearing designation. A catalogue value or a measurement is needed.`,
  };
}
