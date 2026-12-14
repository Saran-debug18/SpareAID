/**
 * Types for the SpareAid deterministic bearing matching engine.
 *
 * This module is pure TypeScript. It does not import Prisma, Next.js, an API
 * route, Groq or Telegram. Callers pass plain objects and get plain objects.
 */

/** Match tiers. T4 is never ranked and never shown in normal results. */
export type Tier = "T1" | "T2" | "T3" | "T4";

/**
 * Where a known value comes from.
 *
 * `stated`     the text or the record states the value.
 * `convention` a written convention gives the value because a code is absent.
 *
 * A caller must not present a `convention` value as a value that was written
 * or measured.
 */
export type ValueProvenance = "stated" | "convention";

/**
 * Three-state attribute value.
 *
 * `unknown` means the data does not say. It is never equal to anything,
 * including another `unknown`.
 */
export type AttributeValue<T> =
  | {
      state: "known";
      value: T;
      source: string;
      /** `stated` when the text states the value, `convention` when it does not. */
      provenance: ValueProvenance;
    }
  | { state: "unknown"; reason: string }
  | { state: "not_applicable"; reason: string };

/** What a suffix code means to the parser. */
export type SuffixClass = "seal" | "clearance" | "cage" | "other" | "unknown";

export type SuffixToken = {
  /** Code as written, upper case. */
  code: string;
  class: SuffixClass;
  /** Short human note. Not used for matching. */
  meaning: string;
};

export type ParseIssueCode =
  | "EMPTY"
  | "UNPARSABLE"
  | "AMBIGUOUS_SUFFIX"
  | "UNKNOWN_SUFFIX";

export type ParseIssue = {
  code: ParseIssueCode;
  message: string;
};

/** The result of parsing one designation string. */
export type ParsedDesignation = {
  /** The text that was parsed, after trimming. */
  raw: string;
  /** True when a base designation was found. */
  ok: boolean;
  /** Base designation without suffixes, for example "6205", "62/22", "NU206". */
  base: string | null;
  /** Letter prefix such as "NU", when present. */
  prefix: string | null;
  /** Digits of the base designation, for example "6205" or "62". */
  digits: string | null;
  /** Bore code after a bore slash, for example "22" in "62/22". */
  boreCode: string | null;
  seal: AttributeValue<string>;
  clearance: AttributeValue<string>;
  cage: AttributeValue<string>;
  otherSuffixes: SuffixToken[];
  unknownSuffixes: SuffixToken[];
  manufacturer: AttributeValue<string>;
  /**
   * Identity string. It lists every attribute, including a value that a
   * written convention gives for an omitted suffix. Two records with the same
   * canonical string describe the same part and the same attribute values.
   * Read `seal`, `clearance` and `cage` for the provenance of each value.
   */
  canonical: string | null;
  /** Short form for display: base plus the suffix codes that were written. */
  display: string | null;
  /** False when two codes of the same class are present, for example C3 and C4. */
  unambiguous: boolean;
  issues: ParseIssue[];
};

/** One part, as a request or as a stock record. */
export type PartInput = {
  /** Optional record id. It is copied to the candidate, never interpreted. */
  id?: string;
  designation: string;
  manufacturer?: string | null;
  boreMm?: number | null;
  outerDiameterMm?: number | null;
  widthMm?: number | null;
};

/**
 * A recorded manufacturer cross-reference.
 *
 * The engine uses a cross-reference only when every field below is present.
 * The engine never creates one.
 */
export type CrossReference = {
  id: string;
  fromDesignation: string;
  toDesignation: string;
  /** Manufacturer of `fromDesignation`, when the source names one. */
  fromManufacturer?: string | null;
  toManufacturer?: string | null;
  /** Document or page title, for example "SKF catalogue PUB BU/P1 17000, p. 412". */
  sourceName: string;
  sourceUrl: string;
  /** Who published the source, for example "SKF". */
  publishedBy: string;
  /** ISO 8601 date on which the record was read. */
  retrievedAt: string;
  note?: string;
};

export type ComparisonResult = "equal" | "differs" | "unknown" | "not_applicable";

export type ComparedAttribute =
  | "baseDesignation"
  | "seal"
  | "clearance"
  | "cage"
  | "otherSuffixes"
  | "boreMm"
  | "outerDiameterMm"
  | "widthMm"
  | "manufacturer";

export type AttributeComparison = {
  attribute: ComparedAttribute;
  label: string;
  requested: string;
  candidate: string;
  result: ComparisonResult;
};

export type MatchReasonCode =
  | "EXACT_MATCH"
  | "CROSS_REFERENCE"
  | "QUALIFIED_ALTERNATIVE"
  | "ACKNOWLEDGEMENT_REQUIRED"
  | "UNVERIFIED_MISSING_ATTRIBUTES"
  | "UNVERIFIED_UNKNOWN_SUFFIX"
  | "UNVERIFIED_AMBIGUOUS_DESIGNATION"
  | "PARSE_FAILED"
  | "BASE_DESIGNATION_MISMATCH"
  | "DIMENSION_CONTRADICTION";

export type MatchReason = {
  code: MatchReasonCode;
  message: string;
};

/** An engineer's written approval of a T3 alternative. */
export type EngineerAcknowledgement = {
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  note?: string;
};

export type MatchCandidate = {
  id: string | null;
  tier: Tier;
  /** Canonical designation when the candidate parses, otherwise the raw text. */
  designation: string;
  rawDesignation: string;
  manufacturer: string | null;
  parsed: ParsedDesignation;
  comparisons: AttributeComparison[];
  /** Attribute rows whose values differ. Empty for T1 and T2. */
  differences: AttributeComparison[];
  /** Attribute labels that are not stated on one or both sides. */
  missing: string[];
  reason: MatchReason;
  evidence: CrossReference | null;
  requiresAcknowledgement: boolean;
  acknowledgement: EngineerAcknowledgement | null;
  /** 1..n for T1, T2 and acknowledged T3. Null for every other candidate. */
  rank: number | null;
  /** False for T4 and for a T3 that waits for engineer opt-in. */
  visibleInNormalResults: boolean;
};

export type MatchOptions = {
  /** Cross-reference records. Only complete records are used. */
  crossReferences?: readonly CrossReference[];
  /** Required before a T3 alternative becomes a normal result. */
  engineerAcknowledgement?: EngineerAcknowledgement | null;
};

export type MatchResult = {
  request: ParsedDesignation;
  /** T1, T2 and acknowledged T3, ranked. */
  matches: MatchCandidate[];
  /** T3 alternatives that wait for engineer opt-in. Not ranked. */
  pendingAcknowledgement: MatchCandidate[];
  /** T4. Hidden from normal results and never ranked. */
  unverified: MatchCandidate[];
  /** Candidates that do not fit the request. */
  rejected: MatchCandidate[];
  warnings: string[];
  ruleSetVersion: string;
};
