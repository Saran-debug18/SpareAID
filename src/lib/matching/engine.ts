import { findCrossReference, crossReferenceIssues } from "./evidence.ts";
import { DIMENSION_FIELDS, resolveDimension } from "./dimensions.ts";
import type { ResolvedDimension } from "./dimensions.ts";
import { parseBearingDesignation } from "./parser.ts";
import type {
  AttributeComparison,
  AttributeValue,
  ComparisonResult,
  ComparedAttribute,
  CrossReference,
  EngineerAcknowledgement,
  MatchCandidate,
  MatchOptions,
  MatchResult,
  ParsedDesignation,
  PartInput,
  Tier,
} from "./types.ts";
import { describeValue } from "./values.ts";

/**
 * Deterministic bearing matching.
 *
 * Input: one request part and a list of candidate parts. Output: classified
 * candidates. The engine is pure. It reads no database, calls no service and
 * writes nothing.
 */

export const RULE_SET_VERSION = "MA-1.2";

/** Thrown when the request itself cannot be used. */
export class MatchingInputError extends Error {
  issues: MatchResult["request"]["issues"];

  constructor(message: string, issues: MatchResult["request"]["issues"] = []) {
    super(message);
    this.name = "MatchingInputError";
    this.issues = issues;
  }
}

const REQUIRED_ATTRIBUTES: ComparedAttribute[] = [
  "baseDesignation",
  "seal",
  "clearance",
  "cage",
  "otherSuffixes",
  "boreMm",
  "outerDiameterMm",
  "widthMm",
];

const TIER_ORDER: Record<Tier, number> = { T1: 0, T2: 1, T3: 2, T4: 3 };

/**
 * Text for a comparison row.
 *
 * A value that a convention gives is marked, so a reader never mistakes it for
 * a value written on the record.
 */
function stringText(value: AttributeValue<string>): string {
  const text = describeValue(value);
  return value.state === "known" && value.provenance === "convention"
    ? `${text} (by convention)`
    : text;
}

function compareStrings(
  requested: AttributeValue<string>,
  candidate: AttributeValue<string>,
): ComparisonResult {
  if (
    requested.state === "not_applicable" &&
    candidate.state === "not_applicable"
  ) {
    return "not_applicable";
  }
  if (requested.state === "not_applicable" || candidate.state === "not_applicable") {
    // A stated code where the designation system has no such position is a
    // difference, not a missing value.
    if (requested.state === "unknown" || candidate.state === "unknown") return "unknown";
    return "differs";
  }
  if (requested.state === "unknown" || candidate.state === "unknown") return "unknown";
  return requested.value === candidate.value ? "equal" : "differs";
}

function compareDimensions(
  requested: ResolvedDimension,
  candidate: ResolvedDimension,
): ComparisonResult {
  if (requested.value === null || candidate.value === null) return "unknown";
  return Math.abs(requested.value - candidate.value) < 1e-6 ? "equal" : "differs";
}

function dimensionText(resolved: ResolvedDimension): string {
  if (resolved.value === null) return "not stated";
  const where =
    resolved.source === "derived from the designation"
      ? "derived from the designation"
      : "stated";
  return `${resolved.value} (${where})`;
}

/** Resolve the three dimensions for one part. */
function resolveDimensions(
  part: PartInput,
  parsed: ParsedDesignation,
): ResolvedDimension[] {
  return DIMENSION_FIELDS.map((entry) =>
    resolveDimension(entry.field, part[entry.field], parsed),
  );
}

/** The first stated dimension that its own designation contradicts. */
function designationConflict(
  dimensions: readonly ResolvedDimension[],
): ResolvedDimension | null {
  return dimensions.find((entry) => entry.contradictsDesignation) ?? null;
}

function row(
  attribute: ComparedAttribute,
  label: string,
  requested: string,
  candidate: string,
  result: ComparisonResult,
): AttributeComparison {
  return { attribute, label, requested, candidate, result };
}

function buildComparisons(
  requestParsed: ParsedDesignation,
  requestDimensions: readonly ResolvedDimension[],
  candidateParsed: ParsedDesignation,
  candidateDimensions: readonly ResolvedDimension[],
): AttributeComparison[] {
  const otherRequested =
    requestParsed.otherSuffixes.length === 0
      ? "none"
      : requestParsed.otherSuffixes.map((token) => token.code).join(",");
  const otherCandidate =
    candidateParsed.otherSuffixes.length === 0
      ? "none"
      : candidateParsed.otherSuffixes.map((token) => token.code).join(",");

  const rows: AttributeComparison[] = [
    row(
      "baseDesignation",
      "Base designation",
      requestParsed.base ?? "not stated",
      candidateParsed.base ?? "not stated",
      requestParsed.base === null || candidateParsed.base === null
        ? "unknown"
        : requestParsed.base === candidateParsed.base
          ? "equal"
          : "differs",
    ),
    row(
      "seal",
      "Seal / shield",
      stringText(requestParsed.seal),
      stringText(candidateParsed.seal),
      compareStrings(requestParsed.seal, candidateParsed.seal),
    ),
    row(
      "clearance",
      "Clearance",
      stringText(requestParsed.clearance),
      stringText(candidateParsed.clearance),
      compareStrings(requestParsed.clearance, candidateParsed.clearance),
    ),
    row(
      "cage",
      "Cage",
      stringText(requestParsed.cage),
      stringText(candidateParsed.cage),
      compareStrings(requestParsed.cage, candidateParsed.cage),
    ),
    row(
      "otherSuffixes",
      "Other suffixes",
      otherRequested,
      otherCandidate,
      requestParsed.unknownSuffixes.length === 0 &&
        candidateParsed.unknownSuffixes.length === 0
        ? otherRequested === otherCandidate
          ? "equal"
          : "differs"
        : "unknown",
    ),
  ];

  DIMENSION_FIELDS.forEach((entry, index) => {
    rows.push(
      row(
        entry.field,
        entry.label,
        dimensionText(requestDimensions[index]),
        dimensionText(candidateDimensions[index]),
        compareDimensions(requestDimensions[index], candidateDimensions[index]),
      ),
    );
  });

  rows.push(
          row(
        "manufacturer",
        "Manufacturer",
        stringText(requestParsed.manufacturer),
        stringText(candidateParsed.manufacturer),
        compareStrings(requestParsed.manufacturer, candidateParsed.manufacturer),
      ),
  );

  return rows;
}

function candidateManufacturer(parsed: ParsedDesignation): string | null {
  return parsed.manufacturer.state === "known" ? parsed.manufacturer.value : null;
}

function createCandidate(input: PartInput, parsed: ParsedDesignation): MatchCandidate {
  return {
    id: input.id ?? null,
    tier: "T4",
    designation: parsed.canonical ?? parsed.raw,
    rawDesignation: input.designation,
    manufacturer: candidateManufacturer(parsed),
    parsed,
    comparisons: [],
    differences: [],
    missing: [],
    reason: { code: "PARSE_FAILED", message: "The candidate was not checked." },
    evidence: null,
    requiresAcknowledgement: false,
    acknowledgement: null,
    rank: null,
    visibleInNormalResults: false,
  };
}

function hasDimensionDifference(comparisons: AttributeComparison[]): boolean {
  return comparisons.some(
    (entry) =>
      (entry.attribute === "boreMm" ||
        entry.attribute === "outerDiameterMm" ||
        entry.attribute === "widthMm") &&
      entry.result === "differs",
  );
}

function requiredRows(comparisons: AttributeComparison[]): AttributeComparison[] {
  return comparisons.filter((entry) => REQUIRED_ATTRIBUTES.includes(entry.attribute));
}

/**
 * Accept an acknowledgement only when it names a person and a valid time.
 * A bare `acknowledged: true` is not a record of an engineer's decision.
 */
function normalizeAcknowledgement(
  acknowledgement: EngineerAcknowledgement | null | undefined,
): EngineerAcknowledgement | null {
  if (!acknowledgement || acknowledgement.acknowledged !== true) return null;
  const by = acknowledgement.acknowledgedBy?.trim();
  const at = acknowledgement.acknowledgedAt?.trim();
  if (!by || !at || Number.isNaN(Date.parse(at))) return null;
  return acknowledgement;
}

function collectReferences(
  references: readonly CrossReference[],
  warnings: string[],
): CrossReference[] {
  const usable: CrossReference[] = [];
  for (const reference of references) {
    const issues = crossReferenceIssues(reference);
    if (issues.length > 0) {
      warnings.push(
        `Cross-reference "${reference?.id ?? "(no id)"}" ignored: ${issues.join("; ")}.`,
      );
      continue;
    }
    usable.push(reference);
  }
  return usable;
}

function compareCandidates(a: MatchCandidate, b: MatchCandidate): number {
  const tier = TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
  if (tier !== 0) return tier;
  if (a.designation !== b.designation) return a.designation < b.designation ? -1 : 1;
  if ((a.id ?? "") !== (b.id ?? "")) return (a.id ?? "") < (b.id ?? "") ? -1 : 1;
  return 0;
}

/**
 * Match one request against candidate parts.
 *
 * @throws MatchingInputError when the request cannot be parsed or is ambiguous.
 */
export function matchRequest(
  request: PartInput,
  candidates: readonly PartInput[],
  options: MatchOptions = {},
): MatchResult {
  const requestParsed = parseBearingDesignation(request.designation, {
    manufacturer: request.manufacturer,
  });

  if (!requestParsed.ok || requestParsed.base === null) {
    throw new MatchingInputError(
      `The request designation "${request.designation}" cannot be parsed. Check the digits and the suffix codes.`,
      requestParsed.issues,
    );
  }
  if (!requestParsed.unambiguous) {
    throw new MatchingInputError(
      `The request designation "${request.designation}" is ambiguous. Remove the conflicting codes before matching.`,
      requestParsed.issues,
    );
  }

  const requestDimensions = resolveDimensions(request, requestParsed);
  const requestConflict = designationConflict(requestDimensions);
  if (requestConflict) {
    throw new MatchingInputError(
      `The request states a dimension that its own designation contradicts. ${requestConflict.note}.`,
      requestParsed.issues,
    );
  }

  const warnings: string[] = [];
  const references = collectReferences(options.crossReferences ?? [], warnings);
  const acknowledgement = normalizeAcknowledgement(options.engineerAcknowledgement);

  const matches: MatchCandidate[] = [];
  const pending: MatchCandidate[] = [];
  const unverified: MatchCandidate[] = [];
  const rejected: MatchCandidate[] = [];

  for (const input of candidates) {
    const parsed = parseBearingDesignation(input.designation, {
      manufacturer: input.manufacturer,
    });
    const candidate = createCandidate(input, parsed);
    const candidateDimensions = resolveDimensions(input, parsed);
    const comparisons = buildComparisons(
      requestParsed,
      requestDimensions,
      parsed,
      candidateDimensions,
    );
    const required = requiredRows(comparisons);

    candidate.comparisons = comparisons;
    candidate.missing = required
      .filter((entry) => entry.result === "unknown")
      .map((entry) => entry.label);

    if (!parsed.ok || parsed.base === null) {
      candidate.reason = {
        code: "PARSE_FAILED",
        message: `The candidate designation "${input.designation}" cannot be parsed, so it is not compared.`,
      };
      rejected.push(candidate);
      continue;
    }

    const baseRow = comparisons[0];
    const requiredDifferences = required.filter((entry) => entry.result === "differs");

    // ------------------------------------------- different base designation --
    if (baseRow.result !== "equal") {
      const evidence = findCrossReference(references, requestParsed, parsed);

      if (!evidence) {
        candidate.reason = {
          code: "BASE_DESIGNATION_MISMATCH",
          message: `Base designation ${requestParsed.base} is not ${parsed.base}, and no complete cross-reference connects them.`,
        };
        rejected.push(candidate);
        continue;
      }

      candidate.evidence = evidence;

      if (!parsed.unambiguous) {
        candidate.reason = {
          code: "UNVERIFIED_AMBIGUOUS_DESIGNATION",
          message:
            "A cross-reference exists, but the candidate designation has two codes for one attribute.",
        };
        unverified.push(candidate);
        continue;
      }
      if (parsed.unknownSuffixes.length > 0) {
        candidate.reason = {
          code: "UNVERIFIED_UNKNOWN_SUFFIX",
          message: `A cross-reference exists, but the suffix "${parsed.unknownSuffixes[0].code}" is not understood.`,
        };
        unverified.push(candidate);
        continue;
      }
      const candidateConflict = designationConflict(candidateDimensions);
      if (candidateConflict) {
        candidate.reason = {
          code: "DIMENSION_CONTRADICTION",
          message: `The cross-reference claims equivalence, but this record contradicts its own designation. ${candidateConflict.note}.`,
        };
        rejected.push(candidate);
        continue;
      }
      if (hasDimensionDifference(comparisons)) {
        candidate.reason = {
          code: "DIMENSION_CONTRADICTION",
          message:
            "The cross-reference claims equivalence, but a stated dimension differs. The evidence and the data disagree.",
        };
        rejected.push(candidate);
        continue;
      }
      if (candidate.missing.length > 0) {
        candidate.reason = {
          code: "UNVERIFIED_MISSING_ATTRIBUTES",
          message: `A cross-reference exists, but these attributes are not stated: ${candidate.missing.join(", ")}.`,
        };
        unverified.push(candidate);
        continue;
      }

      candidate.tier = "T2";
      candidate.visibleInNormalResults = true;
      candidate.reason = {
        code: "CROSS_REFERENCE",
        message: `Designation ${parsed.base} is linked to ${requestParsed.base} by "${evidence.sourceName}" (${evidence.publishedBy}, ${evidence.retrievedAt}).`,
      };
      matches.push(candidate);
      continue;
    }

    // --------------------------------------------- same base designation ----
    if (!parsed.unambiguous) {
      candidate.reason = {
        code: "UNVERIFIED_AMBIGUOUS_DESIGNATION",
        message:
          "The candidate designation has two codes for the same attribute, so its attributes are not known.",
      };
      unverified.push(candidate);
      continue;
    }

    if (parsed.unknownSuffixes.length > 0) {
      candidate.reason = {
        code: "UNVERIFIED_UNKNOWN_SUFFIX",
        message: `The suffix "${parsed.unknownSuffixes[0].code}" is not in the code table, so equality is not proven.`,
      };
      unverified.push(candidate);
      continue;
    }

    if (candidate.missing.length > 0) {
      candidate.reason = {
        code: "UNVERIFIED_MISSING_ATTRIBUTES",
        message: `These attributes are not stated: ${candidate.missing.join(", ")}. Missing data is not equality.`,
      };
      unverified.push(candidate);
      continue;
    }

    const candidateConflict = designationConflict(candidateDimensions);
    if (candidateConflict) {
      candidate.reason = {
        code: "DIMENSION_CONTRADICTION",
        message: `Both records state the same designation, but this record contradicts its own designation. ${candidateConflict.note}.`,
      };
      rejected.push(candidate);
      continue;
    }

    if (hasDimensionDifference(comparisons)) {
      candidate.reason = {
        code: "DIMENSION_CONTRADICTION",
        message:
          "Both records state the same designation but a stated dimension differs. The records must be checked before use.",
      };
      rejected.push(candidate);
      continue;
    }

    if (requiredDifferences.length === 0) {
      const conventionRows = required.filter(
        (entry) =>
          /\(by convention\)/.test(entry.requested) ||
          /\(by convention\)/.test(entry.candidate),
      );

      candidate.tier = "T1";
      candidate.visibleInNormalResults = true;
      candidate.reason = {
        code: "EXACT_MATCH",
        message:
          conventionRows.length === 0
            ? "Same canonical designation and every required attribute is stated and equal."
            : `Same canonical designation and every required attribute agrees. ${conventionRows.length} of them rely on a written convention, not on a value written in the text: ${conventionRows.map((entry) => entry.label).join(", ")}.`,
      };
      matches.push(candidate);
      continue;
    }

    // ------------------------------------------------------ T3 alternative --
    candidate.tier = "T3";
    candidate.differences = requiredDifferences;
    candidate.requiresAcknowledgement = true;

    const differenceText = requiredDifferences
      .map((entry) => `${entry.label}: requested ${entry.requested}, candidate ${entry.candidate}`)
      .join("; ");

    if (acknowledgement) {
      candidate.acknowledgement = acknowledgement;
      candidate.visibleInNormalResults = true;
      candidate.reason = {
        code: "QUALIFIED_ALTERNATIVE",
        message: `Fits the base designation. An engineer accepted these differences: ${differenceText}.`,
      };
      matches.push(candidate);
    } else {
      candidate.reason = {
        code: "ACKNOWLEDGEMENT_REQUIRED",
        message: `Fits the base designation, but an engineer must accept these differences: ${differenceText}.`,
      };
      pending.push(candidate);
    }
  }

  matches.sort(compareCandidates);
  matches.forEach((candidate, index) => {
    candidate.rank = index + 1;
  });
  pending.sort(compareCandidates);
  unverified.sort(compareCandidates);
  rejected.sort(compareCandidates);

  return {
    request: requestParsed,
    matches,
    pendingAcknowledgement: pending,
    unverified,
    rejected,
    warnings,
    ruleSetVersion: RULE_SET_VERSION,
  };
}
