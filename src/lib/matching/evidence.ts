import { parseBearingDesignation } from "./parser.ts";
import type { CrossReference, ParsedDesignation } from "./types.ts";
import { isKnown } from "./values.ts";

/**
 * Cross-reference evidence.
 *
 * A cross-reference is a claim by a document that two designations describe the
 * same part. The engine accepts such a claim only when the record names the
 * document, a link, the publisher and the date it was read. An incomplete
 * record is ignored. The engine never fills a gap with a guess.
 */

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return false;
  return !Number.isNaN(Date.parse(value));
}

/** Every reason that stops the engine from using this record. */
export function crossReferenceIssues(
  reference: CrossReference | null | undefined,
): string[] {
  if (!reference) return ["no cross-reference record"];

  const issues: string[] = [];
  if (!isNonEmptyString(reference.id)) issues.push("missing id");
  if (!isNonEmptyString(reference.fromDesignation)) issues.push("missing fromDesignation");
  if (!isNonEmptyString(reference.toDesignation)) issues.push("missing toDesignation");
  if (!isNonEmptyString(reference.sourceName)) issues.push("missing sourceName");
  if (!isNonEmptyString(reference.sourceUrl)) {
    issues.push("missing sourceUrl");
  } else if (!isHttpUrl(reference.sourceUrl)) {
    issues.push("sourceUrl is not an http(s) link");
  }
  if (!isNonEmptyString(reference.publishedBy)) issues.push("missing publishedBy");
  if (!isNonEmptyString(reference.retrievedAt)) {
    issues.push("missing retrievedAt");
  } else if (!isIsoDate(reference.retrievedAt)) {
    issues.push("retrievedAt is not an ISO 8601 date");
  }
  return issues;
}

export function isUsableCrossReference(
  reference: CrossReference | null | undefined,
): boolean {
  return crossReferenceIssues(reference).length === 0;
}

function sameManufacturer(
  stated: string | null | undefined,
  parsed: ParsedDesignation,
): boolean {
  if (!isNonEmptyString(stated)) return true;
  if (!isKnown(parsed.manufacturer)) return false;
  return (
    stated.trim().replace(/\s+/g, " ").toUpperCase() === parsed.manufacturer.value
  );
}

function sideMatches(
  designation: string,
  manufacturer: string | null | undefined,
  parsed: ParsedDesignation,
): boolean {
  if (!isNonEmptyString(designation)) return false;
  const evidenceSide = parseBearingDesignation(designation);
  if (!evidenceSide.ok || evidenceSide.canonical === null) return false;
  if (!parsed.ok || parsed.canonical === null) return false;
  if (evidenceSide.canonical !== parsed.canonical) return false;
  return sameManufacturer(manufacturer, parsed);
}

/**
 * Find a complete record that connects the request and the candidate.
 * Direction does not matter. An incomplete record is never used.
 */
export function findCrossReference(
  references: readonly CrossReference[],
  request: ParsedDesignation,
  candidate: ParsedDesignation,
): CrossReference | null {
  for (const reference of references) {
    if (!isUsableCrossReference(reference)) continue;

    const direct =
      sideMatches(reference.fromDesignation, reference.fromManufacturer, request) &&
      sideMatches(reference.toDesignation, reference.toManufacturer, candidate);

    const reverse =
      sideMatches(reference.toDesignation, reference.toManufacturer, request) &&
      sideMatches(reference.fromDesignation, reference.fromManufacturer, candidate);

    if (direct || reverse) return reference;
  }
  return null;
}
