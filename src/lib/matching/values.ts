import type { AttributeValue, ValueProvenance } from "./types.ts";

/**
 * A value that is known.
 *
 * Pass `"convention"` only when a written convention gives the value and the
 * text does not. The default is `"stated"`.
 */
export function known<T>(
  value: T,
  source: string,
  provenance: ValueProvenance = "stated",
): AttributeValue<T> {
  return { state: "known", value, source, provenance };
}

/** A value that the record does not state. It is never equal to anything. */
export function unknown<T>(reason: string): AttributeValue<T> {
  return { state: "unknown", reason };
}

/** A value that does not apply to this part. */
export function notApplicable<T>(reason: string): AttributeValue<T> {
  return { state: "not_applicable", reason };
}

export function isKnown<T>(
  value: AttributeValue<T>,
): value is {
  state: "known";
  value: T;
  source: string;
  provenance: ValueProvenance;
} {
  return value.state === "known";
}

/** Short text for a comparison table. Never invents a value. */
export function describeValue<T>(
  value: AttributeValue<T>,
  format: (input: T) => string = String,
): string {
  switch (value.state) {
    case "known":
      return format(value.value);
    case "unknown":
      return "not stated";
    case "not_applicable":
      return "not applicable";
  }
}
