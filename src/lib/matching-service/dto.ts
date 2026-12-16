import type {
  AttributeComparison,
  CrossReference,
  EngineerAcknowledgement,
  MatchReasonCode,
  Tier,
} from "../matching/types.ts";

/**
 * Response shapes for the request-to-match API.
 *
 * These types are shared by the service, the route handler and the dashboard.
 * They contain only data that a client may see: no holder contact details, no
 * coordinates and no bin location.
 */

export type ProvenanceState =
  | "stated"
  | "convention"
  | "derived"
  | "not stated"
  | "not applicable";

export type AttributeProvenance = {
  /** Comparison label, for example "Seal / shield" or "Bore (mm)". */
  label: string;
  state: ProvenanceState;
  value: string | null;
  /** Why the value is known, or why it is not. */
  source: string | null;
};

export type ParsedValueDto = {
  state: "known" | "unknown" | "not_applicable";
  value: string | null;
  provenance: "stated" | "convention" | null;
  note: string | null;
};

export type ParsedDesignationDto = {
  ok: boolean;
  base: string | null;
  display: string | null;
  canonical: string | null;
  manufacturer: string | null;
  seal: ParsedValueDto;
  clearance: ParsedValueDto;
  cage: ParsedValueDto;
  otherSuffixes: string[];
  unknownSuffixes: string[];
  unambiguous: boolean;
  issues: { code: string; message: string }[];
};

export type HolderSummaryDto = {
  id: string;
  code: string;
  name: string;
  area: string | null;
  city: string | null;
  country: string | null;
};

export type AvailabilityDto = {
  condition: string;
  recordedQuantity: number;
  reportedQuantity: number;
  confirmedQuantity: number;
  physicallyVerifiedQuantity: number | null;
  reservedQuantity: number;
  availableQuantity: number;
  remainingReservableQuantity: number;
  unit: "pcs";
};

export type FreshnessDto = {
  recordedAt: string;
  lastVerifiedAt: string | null;
  updatedAt: string;
  /** Days since the last physical check, or since the record was written. */
  ageDays: number;
  /** True when the record needs a physical check before it is trusted. */
  stale: boolean;
  /** True only when a recent physical check supports the quantity. */
  confirmedAvailability: boolean;
  basis: "last physical check" | "recorded quantity only";
};

export type CandidateVerificationDto = {
  id: string;
  reference: string;
  /** Effective status: a pending request past expiresAt is TIMED_OUT. */
  status: string;
  requestedQuantity: number;
  confirmedDesignation: string | null;
  confirmedQuantity: number | null;
  confirmedCondition: string | null;
  note: string | null;
  source: string | null;
  requestedAt: string;
  respondedAt: string | null;
  expiresAt: string;
  /** True only for a pending request whose answer window has ended. */
  expired: boolean;
  /** True only for a recent, holder-reported confirmation. */
  fresh: boolean;
  deliveryStatus: string;
  deliveryAttempts: number;
};

export type CandidateDto = {
  inventoryItemId: string;
  holder: HolderSummaryDto;
  /** The designation exactly as stored. */
  designation: string;
  normalizedDesignation: string;
  parsed: ParsedDesignationDto;
  tier: Tier;
  rank: number | null;
  visibleInNormalResults: boolean;
  reason: { code: MatchReasonCode; message: string };
  comparisons: AttributeComparison[];
  differences: AttributeComparison[];
  missing: string[];
  provenance: AttributeProvenance[];
  evidence: CrossReference | null;
  requiresAcknowledgement: boolean;
  acknowledgement: EngineerAcknowledgement | null;
  availability: AvailabilityDto;
  freshness: FreshnessDto;
  verification: CandidateVerificationDto | null;
};

export type MatchesDto = {
  request: {
    id: string;
    reference: string;
    designation: string;
    manufacturer: string | null;
    quantity: number;
    urgency: string;
    status: string;
    machineLine: string | null;
    neededBy: string | null;
    createdAt: string;
    dimensions: {
      boreMm: number | null;
      outerDiameterMm: number | null;
      widthMm: number | null;
    };
    parsed: ParsedDesignationDto;
  };
  ruleSetVersion: string;
  tiers: {
    /** T1, T2 and acknowledged T3, ranked. */
    matches: CandidateDto[];
    /** T3 alternatives that wait for an engineer. Not ranked. */
    pendingAcknowledgement: CandidateDto[];
    /** T4. Hidden by default and never ranked. */
    unverified: CandidateDto[];
    /** Candidates that do not fit. Shown for investigation only. */
    rejected: CandidateDto[];
  };
  counts: {
    eligibleInventory: number;
    matches: number;
    pendingAcknowledgement: number;
    unverified: number;
    rejected: number;
    stale: number;
    excludedUnavailable: number;
    excludedInactiveHolder: number;
  };
  policy: {
    staleAfterDays: number;
    t3RequiresAcknowledgement: true;
    crossReferenceEvidenceAvailable: boolean;
    /** T1 compares stated attributes. It is not a physical interchangeability check. */
    t1IsNotInterchangeability: true;
  };
  warnings: string[];
};
