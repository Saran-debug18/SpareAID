import Link from "next/link";
import { BadgeCheck, Clock3, FileWarning, MapPin, ShieldQuestion } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { StatusPill } from "@/components/app/status-pill";
import { AttributeTable } from "@/components/matching/attribute-table";
import { RequestVerificationButton } from "@/components/matching/request-verification-button";
import { ReserveStockPanel } from "@/components/matching/reserve-stock-panel";
import { tierMeta } from "@/components/matching/tier-meta";
import type { ReservationRecord } from "@/components/reservations/types";
import type { CandidateDto } from "@/src/lib/matching-service/dto";

function conditionLabel(condition: string): string {
  switch (condition) {
    case "NEW":
      return "New";
    case "USED":
      return "Used";
    case "REFURBISHED":
      return "Refurbished";
    case "DAMAGED":
      return "Damaged";
    case "UNKNOWN":
      return "Unknown";
    default:
      return condition;
  }
}

function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toISOString().slice(0, 16).replace("T", " ") + "Z";
}

function verificationTone(verification: CandidateDto["verification"]): "positive" | "pending" | "negative" | "muted" | "neutral" {
  if (!verification) return "neutral";
  if (
    (verification.status === "CONFIRMED" ||
      verification.status === "PARTIALLY_AVAILABLE") &&
    verification.fresh
  ) {
    return "positive";
  }
  if (verification.status === "PENDING") return "pending";
  if (
    verification.status === "UNAVAILABLE" ||
    verification.status === "NEEDS_CLARIFICATION" ||
    (verification.status === "CONFIRMED" ||
      verification.status === "PARTIALLY_AVAILABLE")
  ) {
    return verification.status === "UNAVAILABLE" ||
      verification.status === "NEEDS_CLARIFICATION"
      ? "negative"
      : "pending";
  }
  return "muted";
}

function verificationSummary(verification: NonNullable<CandidateDto["verification"]>): string {
  if (verification.status === "CONFIRMED" || verification.status === "PARTIALLY_AVAILABLE") {
    const verb = verification.status === "PARTIALLY_AVAILABLE" ? "partially confirmed" : "confirmed";
    const parts = [
      `Holder ${verb}`,
      verification.confirmedQuantity !== null ? `${verification.confirmedQuantity} pcs` : null,
      verification.confirmedCondition ? conditionLabel(verification.confirmedCondition) : null,
      verification.confirmedDesignation ?? null,
      verification.fresh ? "fresh" : "stale — not fresh",
      `${shortDate(verification.respondedAt)} via Telegram`,
    ].filter(Boolean);
    return parts.join(" · ");
  }
  if (verification.status === "UNAVAILABLE") {
    return `Holder reported unavailable · ${shortDate(verification.respondedAt)} via Telegram`;
  }
  if (verification.status === "NEEDS_CLARIFICATION") {
    return `Holder requested assistance · ${shortDate(verification.respondedAt)} via Telegram`;
  }
  if (verification.status === "PENDING") {
    if (verification.deliveryStatus === "FAILED") {
      return `Telegram delivery failed after ${verification.deliveryAttempts} attempt${verification.deliveryAttempts === 1 ? "" : "s"} · retry available`;
    }
    return `Check sent to holder · waiting for answer · expires ${shortDate(verification.expiresAt)}`;
  }
  if (verification.status === "TIMED_OUT") {
    return `Check expired without a holder answer · ${shortDate(verification.expiresAt)}`;
  }
  return `Telegram check ${verification.status.toLowerCase()}`;
}

export function MatchCard({
  candidate,
  position,
  acknowledged = false,
  requestId,
  requestQuantity,
  reservations = [],
  onVerificationChanged,
  onReservationChanged,
}: {
  candidate: CandidateDto;
  position?: number;
  acknowledged?: boolean;
  requestId?: string;
  requestQuantity?: number;
  reservations?: ReservationRecord[];
  onVerificationChanged?: () => Promise<void>;
  onReservationChanged?: () => Promise<void>;
}) {
  const meta = tierMeta[candidate.tier];
  const unverified = candidate.tier === "T4";
  const canReserve =
    Boolean(requestId && onReservationChanged) &&
    (candidate.tier === "T1" ||
      candidate.tier === "T2" ||
      (candidate.tier === "T3" && acknowledged));
  const short = candidate.availability.remainingReservableQuantity <= 0;
  const stale = candidate.freshness.stale;

  return (
    <article
      className={`border bg-white ${
        unverified ? "border-charcoal/20 border-dashed" : "border-charcoal/20"
      }`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-charcoal/15 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-charcoal/25 font-mono text-[10px] tracking-label text-charcoal">
            {candidate.tier}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              {position ? (
                <span className="font-mono text-[9px] tracking-label text-charcoal/35">
                  {String(position).padStart(2, "0")}
                </span>
              ) : null}
              <h3 className="font-display text-2xl uppercase leading-none tracking-wide sm:text-[28px]">
                {candidate.designation}
              </h3>
            </div>
            <p className="mt-1.5 text-[11px] text-charcoal/55">
              {candidate.holder.code} · {candidate.holder.name} ·{" "}
              {conditionLabel(candidate.availability.condition)}
            </p>
            {(candidate.holder.area || candidate.holder.city) ? (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-charcoal/50">
                <MapPin aria-hidden="true" className="h-3 w-3 shrink-0 text-charcoal/35" />
                {[candidate.holder.area, candidate.holder.city, candidate.holder.country]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
          </div>
        </div>

        <div className="text-right">
          <p className="font-display text-2xl leading-none tracking-tightest">
            {candidate.availability.remainingReservableQuantity}
            <span className="ml-1 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
              pcs
            </span>
          </p>
          <p className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            reported {candidate.availability.reportedQuantity} · verified{" "}
            {candidate.availability.physicallyVerifiedQuantity !== null
              ? candidate.availability.physicallyVerifiedQuantity
              : "none"}{" "}
            · reserved {candidate.availability.reservedQuantity}
          </p>
        </div>
      </header>

      {candidate.verification ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-charcoal/10 bg-ivory/40 px-4 py-2.5 sm:px-5">
          <StatusPill tone={verificationTone(candidate.verification)}>
            Telegram check
          </StatusPill>
          <span className="text-[11px] leading-relaxed text-charcoal/65">
            {verificationSummary(candidate.verification)}
          </span>
        </div>
      ) : null}

      <div className="grid border-b border-charcoal/10 sm:grid-cols-2 sm:divide-x sm:divide-charcoal/10">
        <dl className="space-y-2 px-4 py-3.5 sm:px-5">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Stock record
            </dt>
            <dd className="font-mono text-[10px] uppercase tracking-label text-charcoal">
              {candidate.inventoryItemId.slice(0, 12)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Last physical check
            </dt>
            <dd className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
              {candidate.freshness.lastVerifiedAt
                ? new Date(candidate.freshness.lastVerifiedAt).toISOString().slice(0, 10)
                : "Never checked"}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Freshness
            </dt>
            <dd className="text-right">
              {stale ? (
                <StatusPill tone="pending">
                  <Clock3 aria-hidden="true" className="h-2.5 w-2.5" />
                  {candidate.freshness.ageDays} days · needs check
                </StatusPill>
              ) : (
                <StatusPill tone="positive">
                  <BadgeCheck aria-hidden="true" className="h-2.5 w-2.5" />
                  Checked
                </StatusPill>
              )}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Physically verified
            </dt>
            <dd className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
              {candidate.availability.physicallyVerifiedQuantity !== null &&
              candidate.freshness.confirmedAvailability
                ? `${candidate.availability.physicallyVerifiedQuantity} pcs (checked)`
                : candidate.availability.physicallyVerifiedQuantity !== null
                  ? `${candidate.availability.physicallyVerifiedQuantity} pcs (stale)`
                  : "Not verified (reported only)"}
            </dd>
          </div>
        </dl>

        <div className="border-t border-charcoal/10 px-4 py-3.5 sm:border-t-0 sm:px-5">
          <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            Why this tier
          </p>
          <p className="mt-1.5 text-[12px] leading-snug text-charcoal">
            {candidate.reason.message}
          </p>

          {candidate.evidence ? (
            <div className="mt-3 border border-charcoal/15 bg-ivory/60 px-2.5 py-2">
              <p className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                <BadgeCheck aria-hidden="true" className="h-3 w-3 text-safety-ink" />
                {candidate.evidence.sourceName}
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-charcoal/50">
                {candidate.evidence.publishedBy} · read {candidate.evidence.retrievedAt}
              </p>
            </div>
          ) : null}

          {candidate.missing.length > 0 ? (
            <div className="mt-3 border border-dashed border-charcoal/25 px-2.5 py-2">
              <p className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                <FileWarning aria-hidden="true" className="h-3 w-3" />
                Not stated
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-charcoal/45">
                {candidate.missing.join(", ")}. Missing data is not equality.
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="px-4 py-3.5 sm:px-5">
        <AttributeTable
          comparisons={candidate.comparisons}
          provenance={candidate.provenance}
          caption={`Attribute comparison for ${candidate.designation} against the requested part.`}
        />
        {candidate.tier === "T1" ? (
          <p className="mt-2.5 border-l-2 border-charcoal/15 pl-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
            T1 means the stated attributes agree. It is not a physical
            interchangeability check.
          </p>
        ) : null}
      </div>

      {canReserve && requestId && onReservationChanged ? (
        <ReserveStockPanel
          requestId={requestId}
          inventoryItemId={candidate.inventoryItemId}
          requestedQuantity={requestQuantity ?? 1}
          remainingReservable={candidate.availability.remainingReservableQuantity}
          physicallyVerifiedQuantity={candidate.availability.physicallyVerifiedQuantity}
          tier={candidate.tier}
          reservations={reservations}
          onChanged={onReservationChanged}
        />
      ) : null}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/15 bg-ivory/40 px-4 py-2.5 sm:px-5">
        <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          Record {candidate.inventoryItemId.slice(0, 12)} · {meta.short}
          {acknowledged ? " · acknowledged" : ""}
        </span>

        {unverified ? (
          <StatusPill tone="muted">
            <ShieldQuestion aria-hidden="true" className="h-2.5 w-2.5" />
            Investigation only
          </StatusPill>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {short ? (
              <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                Combine holders
              </span>
            ) : null}
            {requestId && onVerificationChanged ? (
              <RequestVerificationButton
                requestId={requestId}
                inventoryItemId={candidate.inventoryItemId}
                verification={candidate.verification}
                onChanged={onVerificationChanged}
              />
            ) : (
              <Link href="/verification" className={`${btn.dark} px-3 py-2 text-[9px]`}>
                Request physical check
              </Link>
            )}
          </div>
        )}
      </footer>
    </article>
  );
}
