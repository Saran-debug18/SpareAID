import { resolveDimension } from "../matching/dimensions.ts";
import type { ResolvedDimension } from "../matching/dimensions.ts";
import type {
  AttributeValue,
  MatchCandidate,
  PartInput,
  ParsedDesignation,
} from "../matching/types.ts";
import type {
  AttributeProvenance,
  AvailabilityDto,
  CandidateDto,
  FreshnessDto,
  ParsedDesignationDto,
  ParsedValueDto,
} from "./dto.ts";
import type {
  InventoryRow,
  RequestRow,
  VerificationSummaryRow,
} from "./repository.ts";

/**
 * Database to engine adapter.
 *
 * This module is pure. It reads plain row shapes and writes plain engine
 * inputs and API DTOs. It never invents a value: a NULL column becomes a
 * missing field, and the engine decides what that means.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Engine input for a stock record. */
export function toInventoryPart(row: InventoryRow): PartInput {
  return {
    id: row.id,
    designation: row.designation,
    manufacturer: row.manufacturer,
    boreMm: row.boreMm,
    outerDiameterMm: row.outerDiameterMm,
    widthMm: row.widthMm,
  };
}

/** Engine input for the request. */
export function toRequestPart(row: RequestRow): PartInput {
  return {
    designation: row.designation,
    manufacturer: row.manufacturer,
    boreMm: row.boreMm,
    outerDiameterMm: row.outerDiameterMm,
    widthMm: row.widthMm,
  };
}

function parsedValue(value: AttributeValue<string>): ParsedValueDto {
  switch (value.state) {
    case "known":
      return {
        state: "known",
        value: value.value,
        provenance: value.provenance,
        note: value.source,
      };
    case "unknown":
      return {
        state: "unknown",
        value: null,
        provenance: null,
        note: value.reason,
      };
    case "not_applicable":
      return {
        state: "not_applicable",
        value: null,
        provenance: null,
        note: value.reason,
      };
  }
}

export function toParsedDto(parsed: ParsedDesignation): ParsedDesignationDto {
  return {
    ok: parsed.ok,
    base: parsed.base,
    display: parsed.display,
    canonical: parsed.canonical,
    manufacturer:
      parsed.manufacturer.state === "known" ? parsed.manufacturer.value : null,
    seal: parsedValue(parsed.seal),
    clearance: parsedValue(parsed.clearance),
    cage: parsedValue(parsed.cage),
    otherSuffixes: parsed.otherSuffixes.map((token) => token.code),
    unknownSuffixes: parsed.unknownSuffixes.map((token) => token.code),
    unambiguous: parsed.unambiguous,
    issues: parsed.issues.map((issue) => ({ code: issue.code, message: issue.message })),
  };
}

function designationProvenance(
  label: string,
  value: AttributeValue<string>,
): AttributeProvenance {
  if (value.state === "known") {
    return {
      label,
      state: value.provenance === "convention" ? "convention" : "stated",
      value: value.value,
      source: value.source,
    };
  }
  if (value.state === "not_applicable") {
    return { label, state: "not applicable", value: null, source: value.reason };
  }
  return { label, state: "not stated", value: null, source: value.reason };
}

function dimensionProvenance(
  label: string,
  resolved: ResolvedDimension,
): AttributeProvenance {
  if (resolved.value === null) {
    return { label, state: "not stated", value: null, source: resolved.note };
  }
  return {
    label,
    state:
      resolved.source === "derived from the designation" ? "derived" : "stated",
    value: String(resolved.value),
    source: resolved.note,
  };
}

/**
 * Where each compared value came from.
 *
 * `stated`     written in the designation or the record.
 * `convention` given by a documented suffix convention.
 * `derived`    given by the bore rule from the designation.
 * `not stated` no value.
 */
export function provenanceFor(
  parsed: ParsedDesignation,
  row: Pick<InventoryRow, "boreMm" | "outerDiameterMm" | "widthMm">,
): AttributeProvenance[] {
  return [
    designationProvenance("Seal / shield", parsed.seal),
    designationProvenance("Clearance", parsed.clearance),
    designationProvenance("Cage", parsed.cage),
    dimensionProvenance("Bore (mm)", resolveDimension("boreMm", row.boreMm, parsed)),
    dimensionProvenance(
      "Outer diameter (mm)",
      resolveDimension("outerDiameterMm", row.outerDiameterMm, parsed),
    ),
    dimensionProvenance(
      "Width (mm)",
      resolveDimension("widthMm", row.widthMm, parsed),
    ),
  ];
}

export function availabilityOf(row: InventoryRow): AvailabilityDto {
  const remaining = availableQuantity(row);
  return {
    condition: row.condition,
    recordedQuantity: row.recordedQuantity,
    reportedQuantity: row.recordedQuantity,
    confirmedQuantity: row.confirmedQuantity,
    physicallyVerifiedQuantity: row.physicallyVerifiedQuantity ?? null,
    reservedQuantity: row.reservedQuantity,
    availableQuantity: remaining,
    remainingReservableQuantity: remaining,
    unit: "pcs",
  };
}

/** Confirmed stock minus active reservations. Never below zero. */
export function availableQuantity(row: InventoryRow): number {
  return Math.max(0, row.confirmedQuantity - row.reservedQuantity);
}

/**
 * Freshness.
 *
 * A record is stale when no person has checked it, or when the last check is
 * older than the limit. A stale record is still shown, but it is not treated
 * as physically confirmed availability.
 */
export function freshnessOf(
  row: InventoryRow,
  now: Date,
  staleAfterDays: number,
): FreshnessDto {
  const basisDate = row.lastVerifiedAt ?? row.recordedAt;
  const ageDays = Math.max(
    0,
    Math.floor((now.getTime() - basisDate.getTime()) / DAY_MS),
  );
  const stale = row.lastVerifiedAt === null || ageDays > staleAfterDays;

  return {
    recordedAt: row.recordedAt.toISOString(),
    lastVerifiedAt: row.lastVerifiedAt ? row.lastVerifiedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    ageDays,
    stale,
    confirmedAvailability: !stale,
    basis: row.lastVerifiedAt ? "last physical check" : "recorded quantity only",
  };
}

function verificationDtoOf(
  verification: VerificationSummaryRow | null | undefined,
  now: Date,
  staleAfterDays: number,
): CandidateDto["verification"] {
  if (!verification) return null;
  const answerWindowEnded =
    verification.status === "PENDING" &&
    verification.expiresAt.getTime() <= now.getTime();
  const status = answerWindowEnded ? "TIMED_OUT" : verification.status;
  const confirmed =
    status === "CONFIRMED" || status === "PARTIALLY_AVAILABLE";
  const respondedAgeDays = verification.respondedAt
    ? Math.max(
        0,
        Math.floor((now.getTime() - verification.respondedAt.getTime()) / DAY_MS),
      )
    : null;
  const fresh =
    confirmed &&
    verification.respondedAt !== null &&
    verification.respondedAt.getTime() <= verification.expiresAt.getTime() &&
    verification.respondedAt.getTime() <= now.getTime() &&
    respondedAgeDays !== null &&
    respondedAgeDays <= staleAfterDays;

  return {
    id: verification.id,
    reference: verification.reference,
    status,
    requestedQuantity: verification.requestedQuantity,
    confirmedDesignation: verification.confirmedDesignation,
    confirmedQuantity: verification.confirmedQuantity,
    confirmedCondition: verification.confirmedCondition,
    note: verification.responseNote,
    source: verification.responseSource,
    requestedAt: verification.requestedAt.toISOString(),
    respondedAt: verification.respondedAt
      ? verification.respondedAt.toISOString()
      : null,
    expiresAt: verification.expiresAt.toISOString(),
    expired: answerWindowEnded,
    fresh,
    deliveryStatus: verification.notificationStatus,
    deliveryAttempts: verification.notificationAttempts,
  };
}

/** One engine candidate plus the stock facts around it. */
export function toCandidateDto(
  candidate: MatchCandidate,
  row: InventoryRow,
  now: Date,
  staleAfterDays: number,
  verification: VerificationSummaryRow | null = null,
): CandidateDto {
  return {
    inventoryItemId: row.id,
    holder: {
      id: row.holder.id,
      code: row.holder.code,
      name: row.holder.name,
      area: row.holder.area,
      city: row.holder.city,
      country: row.holder.country,
    },
    designation: row.designation,
    normalizedDesignation: row.normalizedDesignation,
    parsed: toParsedDto(candidate.parsed),
    tier: candidate.tier,
    rank: candidate.rank,
    visibleInNormalResults: candidate.visibleInNormalResults,
    reason: candidate.reason,
    comparisons: candidate.comparisons,
    differences: candidate.differences,
    missing: candidate.missing,
    provenance: provenanceFor(candidate.parsed, row),
    evidence: candidate.evidence,
    requiresAcknowledgement: candidate.requiresAcknowledgement,
    acknowledgement: candidate.acknowledgement,
    availability: availabilityOf(row),
    freshness: freshnessOf(row, now, staleAfterDays),
    verification: verificationDtoOf(verification, now, staleAfterDays),
  };
}
