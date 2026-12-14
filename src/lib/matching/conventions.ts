import type { AttributeValue } from "./types.ts";
import { known, notApplicable, unknown } from "./values.ts";

/**
 * Suffix conventions.
 *
 * A suffix that the text does not contain is only a value when the designation
 * system defines one for the missing suffix. Each rule below states the value,
 * the written basis, and the bearing types it applies to. Outside those types
 * the engine does not invent a value.
 *
 * These rules are the only place where the engine goes past the literal text.
 */

/** The part of a parsed designation that the rules need. */
export type DesignationFacts = {
  prefix: string | null;
  digits: string | null;
};

/**
 * Radial ball bearing series. These are the designations that use a seal or
 * shield code as part of the suffix system, so an absent code means "open".
 */
const BALL_SERIES = ["60", "62", "63", "64", "68", "69", "16", "42", "43", "44"];

/** Letter prefixes that still start a radial ball bearing designation. */
const BALL_PREFIXES = new Set(["", "MR", "W", "IC", "QJ"]);

/**
 * True when the designation is a radial ball bearing.
 *
 * Cylindrical, spherical, taper and needle roller bearings do not put a seal or
 * shield code in the designation system. Their seal state is therefore not
 * stated by the text.
 */
export function isRadialBallBearing(facts: DesignationFacts): boolean {
  if (!facts.digits) return false;
  const prefix = facts.prefix ?? "";
  if (prefix === "MR" || prefix === "W") return true;
  if (!BALL_PREFIXES.has(prefix)) return false;
  const digits = facts.digits;
  return BALL_SERIES.some((series) => digits.startsWith(series));
}

const OPEN_SOURCE =
  "no seal or shield code written: open bearing, per the radial ball bearing designation convention";
const NO_SEAL_POSITION =
  "this bearing type has no seal or shield code in its designation system, so the seal attribute does not apply";

/**
 * Seal or shield when the designation has no seal code.
 *
 * The value is a convention, not a value written in the text, so its
 * provenance is `"convention"`.
 */
export function sealFromDesignation(facts: DesignationFacts): AttributeValue<string> {
  return isRadialBallBearing(facts)
    ? known("OPEN", OPEN_SOURCE, "convention")
    : notApplicable(NO_SEAL_POSITION);
}

const CN_SOURCE =
  "no clearance code written: normal clearance, per the clearance grade convention";

/** Clearance when the designation has no clearance code. */
export function clearanceFromDesignation(facts: DesignationFacts): AttributeValue<string> {
  if (!facts.digits) {
    return unknown("the designation has no base series, so normal clearance is not established");
  }
  return known("CN", CN_SOURCE, "convention");
}

const NO_CAGE_CODE_SOURCE =
  "no cage code written: the cage is not identified in the designation. Only the absence of a cage code is known, not a cage material or design";

/** Cage when the designation has no cage code. */
export function cageFromDesignation(facts: DesignationFacts): AttributeValue<string> {
  if (!facts.digits) {
    return unknown("the designation has no base series, so a cage state is not established");
  }
  return known("NO-CODE", NO_CAGE_CODE_SOURCE, "convention");
}
