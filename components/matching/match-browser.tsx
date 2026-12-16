"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, Lock, ShieldAlert } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { EmptyState } from "@/components/app/empty-state";
import { StatusPill } from "@/components/app/status-pill";
import { MatchCard } from "@/components/matching/match-card";
import type { ReservationRecord } from "@/components/reservations/types";
import type { CandidateDto, MatchesDto } from "@/src/lib/matching-service/dto";

type LoadState = "idle" | "working" | "failed";

function uniqueDifferences(candidates: CandidateDto[]) {
  const seen = new Set<string>();
  const rows: { label: string; requested: string; candidate: string }[] = [];
  for (const candidate of candidates) {
    for (const row of candidate.differences) {
      if (seen.has(row.label)) continue;
      seen.add(row.label);
      rows.push({
        label: row.label,
        requested: row.requested,
        candidate: row.candidate,
      });
    }
  }
  return rows;
}

export function MatchBrowser({
  requestId,
  initial,
}: {
  requestId: string;
  initial: MatchesDto;
}) {
  const [data, setData] = useState<MatchesDto>(initial);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [hideUsed, setHideUsed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [showT4, setShowT4] = useState(false);
  const [ackState, setAckState] = useState<LoadState>("idle");
  const [ackError, setAckError] = useState<string | null>(null);

  const requestQuantity = data.request.quantity;

  const keep = useMemo(
    () => (candidate: CandidateDto) => {
      if (
        availableOnly &&
        candidate.availability.availableQuantity < requestQuantity
      ) {
        return false;
      }
      if (hideUsed && candidate.availability.condition === "USED") return false;
      return true;
    },
    [availableOnly, hideUsed, requestQuantity],
  );

  const ranked = data.tiers.matches.filter(keep);
  const pending = data.tiers.pendingAcknowledgement.filter(keep);
  const unverified = data.tiers.unverified.filter(keep);
  const rejected = data.tiers.rejected;

  const byTier = (tier: string) => ranked.filter((candidate) => candidate.tier === tier);
  const differences = uniqueDifferences(data.tiers.pendingAcknowledgement);
  const filtersActive = availableOnly || hideUsed;

  const totalCandidates =
    data.tiers.matches.length +
    data.tiers.pendingAcknowledgement.length +
    data.tiers.unverified.length +
    data.tiers.rejected.length;

  const loadReservations = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/reservations?requestId=${encodeURIComponent(requestId)}&pageSize=100`,
        { cache: "no-store", headers: { accept: "application/json" } },
      );
      const body = await response.json().catch(() => null);
      if (response.ok && Array.isArray(body?.data)) {
        setReservations(body.data as ReservationRecord[]);
      }
    } catch {
      /* ignore transient fetch failure; user action reloads */
    }
  }, [requestId]);

  useEffect(() => {
    void loadReservations();
  }, [loadReservations]);

  const reservationsByItem = useMemo(() => {
    const map = new Map<string, ReservationRecord[]>();
    for (const r of reservations) {
      const list = map.get(r.inventoryItem.id) ?? [];
      list.push(r);
      map.set(r.inventoryItem.id, list);
    }
    return map;
  }, [reservations]);

  async function reloadMatches() {
    try {
      const [matchRes] = await Promise.all([
        fetch(`/api/requests/${encodeURIComponent(requestId)}/matches`, {
          cache: "no-store",
          headers: { accept: "application/json" },
        }),
        loadReservations(),
      ]);
      const body = await matchRes.json().catch(() => null);
      if (!matchRes.ok || !body || body.data === null) {
        setAckError(
          body?.error?.message ??
            "The state changed but the match list could not be refreshed. Reload the page.",
        );
        return;
      }
      setData(body.data as MatchesDto);
      setAckError(null);
    } catch {
      setAckError(
        "The state changed but the match list could not be refreshed. Reload the page.",
      );
    }
  }

  async function acknowledgeT3() {
    setAckState("working");
    setAckError(null);
    try {
      const response = await fetch(
        `/api/requests/${encodeURIComponent(requestId)}/matches`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ acknowledged: true }),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setAckState("failed");
        setAckError(
          body?.error?.message ??
            "The acknowledgement was not recorded. No match result was changed.",
        );
        return;
      }
      setData(body.data as MatchesDto);
      setAckState("idle");
    } catch {
      setAckState("failed");
      setAckError(
        "The API could not be reached. No match result was changed and no stock was held.",
      );
    }
  }

  if (totalCandidates === 0) {
    return (
      <div className="space-y-4">
        <EmptyState
          title="No inventory candidates"
          copy={`No eligible stock record was returned for request ${data.request.reference}. A record must come from an active holder and must have confirmed stock that is not reserved.`}
        />
        <p className="border border-charcoal/15 bg-white px-4 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
          Excluded inventory: {data.counts.excludedUnavailable} unavailable or
          empty, {data.counts.excludedInactiveHolder} at inactive holders. This is
          not an error. Add stock or check the designation.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border border-charcoal/15 bg-white px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            Filter
          </span>
          <label className="flex cursor-pointer items-center gap-2 font-mono text-[9px] uppercase tracking-label text-charcoal/65">
            <input
              type="checkbox"
              checked={availableOnly}
              onChange={() => setAvailableOnly((value) => !value)}
              className="h-3 w-3 accent-charcoal"
            />
            Quantity ≥ {requestQuantity}
          </label>
          <label className="flex cursor-pointer items-center gap-2 font-mono text-[9px] uppercase tracking-label text-charcoal/65">
            <input
              type="checkbox"
              checked={hideUsed}
              onChange={() => setHideUsed((value) => !value)}
              className="h-3 w-3 accent-charcoal"
            />
            New or refurbished
          </label>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
            {ranked.length + pending.length} of {totalCandidates} shown
          </span>
          {filtersActive ? (
            <button
              type="button"
              onClick={() => {
                setAvailableOnly(false);
                setHideUsed(false);
              }}
              className="font-mono text-[9px] uppercase tracking-label text-safety-ink underline decoration-safety-ink/40 underline-offset-4"
            >
              Reset
            </button>
          ) : null}
        </div>
      </div>

      {ackError ? (
        <p
          role="alert"
          className="mt-3 border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/70"
        >
          {ackError}
        </p>
      ) : null}

      <div className="mt-8 space-y-8">
        {(["T1", "T2"] as const).map((tier) => {
          const matches = byTier(tier);
          return (
            <section key={tier} id={tier.toLowerCase()} aria-labelledby={`${tier}-heading`}>
              <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-charcoal/25 pb-2">
                <div className="flex items-baseline gap-3">
                  <span
                    className={`font-mono text-[10px] tracking-label ${
                      tier === "T1" ? "text-safety-ink" : "text-charcoal/40"
                    }`}
                  >
                    {tier}
                  </span>
                  <h2
                    id={`${tier}-heading`}
                    className="font-display text-xl uppercase leading-none tracking-wide sm:text-2xl"
                  >
                    {tier === "T1" ? "Exact designation match" : "Source-backed cross-reference"}
                  </h2>
                </div>
                <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                  {matches.length} shown
                </p>
              </header>

              <div className="mt-3 space-y-3">
                {matches.length > 0 ? (
                  matches.map((candidate) => (
                    <MatchCard
                      key={candidate.inventoryItemId}
                      candidate={candidate}
                      position={candidate.rank ?? undefined}
                      requestId={requestId}
                      requestQuantity={requestQuantity}
                      reservations={reservationsByItem.get(candidate.inventoryItemId) ?? []}
                      onVerificationChanged={reloadMatches}
                      onReservationChanged={reloadMatches}
                    />
                  ))
                ) : (
                  <p className="border border-dashed border-charcoal/25 bg-white px-4 py-5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                    {tier === "T2"
                      ? "No cross-reference record links a stock designation to this request. The engine never guesses one."
                      : "No exact candidate. A candidate needs every required attribute stated on both records."}
                  </p>
                )}
              </div>
            </section>
          );
        })}

        <section id="t3" aria-labelledby="T3-heading">
          <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-charcoal/25 pb-2">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-[10px] tracking-label text-charcoal/40">T3</span>
              <h2
                id="T3-heading"
                className="font-display text-xl uppercase leading-none tracking-wide sm:text-2xl"
              >
                Qualified alternative
              </h2>
            </div>
            <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
              {pending.length} waiting · {byTier("T3").length} accepted
            </p>
          </header>

          {byTier("T3").length > 0 ? (
            <div className="mt-3 space-y-3">
              <p className="flex flex-wrap items-center gap-2 border border-safety-ink/40 bg-safety/[0.05] px-3 py-2.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5" />
                Accepted by an engineer · still not auto-recommended
              </p>
              {byTier("T3").map((candidate) => (
                <MatchCard
                  key={candidate.inventoryItemId}
                  candidate={candidate}
                  position={candidate.rank ?? undefined}
                  acknowledged
                  requestId={requestId}
                  requestQuantity={requestQuantity}
                  reservations={reservationsByItem.get(candidate.inventoryItemId) ?? []}
                  onVerificationChanged={reloadMatches}
                  onReservationChanged={reloadMatches}
                />
              ))}
            </div>
          ) : null}

          {pending.length > 0 ? (
            <div className="mt-3">
              {(
                <div className="border border-dashed border-safety-ink/45 bg-safety/[0.04] px-4 py-4 sm:px-5">
                  <div className="flex items-start gap-3">
                    <Lock
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-safety-ink"
                      strokeWidth={1.75}
                    />
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-label text-safety-ink">
                        Hidden until acknowledged
                      </p>
                      <p className="mt-1.5 max-w-xl text-[12px] leading-relaxed text-charcoal/65">
                        {pending.length} candidate{pending.length === 1 ? "" : "s"} fit the
                        base designation but differ from the request. They stay out of
                        the ranked list until an engineer accepts the differences.
                      </p>

                      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5">
                        {differences.map((difference) => (
                          <div key={difference.label} className="flex items-baseline gap-2">
                            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                              {difference.label}
                            </dt>
                            <dd className="font-mono text-[9px] uppercase tracking-label text-charcoal">
                              {difference.requested} → {difference.candidate}
                            </dd>
                          </div>
                        ))}
                      </dl>

                      <label className="mt-4 flex cursor-pointer items-start gap-2.5 border-t border-safety-ink/20 pt-3">
                        <input
                          type="checkbox"
                          checked={acknowledged}
                          onChange={(event) => setAcknowledged(event.target.checked)}
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-charcoal"
                        />
                        <span className="text-[11px] leading-relaxed text-charcoal/65">
                          I acknowledge the attribute differences and want to see the
                          qualified candidates.
                        </span>
                      </label>

                      <button
                        type="button"
                        disabled={!acknowledged || ackState === "working"}
                        onClick={acknowledgeT3}
                        className={`${btn.dark} mt-3 disabled:cursor-not-allowed disabled:border-charcoal/20 disabled:bg-charcoal/10 disabled:text-charcoal/35`}
                      >
                        {ackState === "working"
                          ? "Recording acknowledgement"
                          : "Show qualified alternatives"}
                        <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : data.tiers.matches.some((candidate) => candidate.tier === "T3") ? null : (
            <p className="mt-3 border border-dashed border-charcoal/25 bg-white px-4 py-5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
              No qualified alternative. A T3 needs the same base designation and every
              required attribute stated.
            </p>
          )}
        </section>

        <section id="t4" aria-labelledby="T4-heading">
          <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-charcoal/25 pb-2">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-[10px] tracking-label text-charcoal/40">T4</span>
              <h2
                id="T4-heading"
                className="font-display text-xl uppercase leading-none tracking-wide sm:text-2xl"
              >
                Unverified · investigation
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowT4((value) => !value)}
              aria-expanded={showT4}
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/55 underline decoration-charcoal/25 underline-offset-4 hover:text-charcoal"
            >
              {showT4
                ? "Hide investigation list"
                : `Show investigation list (${unverified.length})`}
            </button>
          </header>

          <p className="mt-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
            Never ranked. Missing or unclear data. Check the marking in person before
            any offer is discussed.
          </p>

          {showT4 ? (
            <div className="mt-3 space-y-3">
              {unverified.length > 0 ? (
                unverified.map((candidate) => (
                  <MatchCard
                    key={candidate.inventoryItemId}
                    candidate={candidate}
                  />
                ))
              ) : (
                <p className="border border-dashed border-charcoal/25 bg-white px-4 py-5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                  No unverified record passes the active filters.
                </p>
              )}
            </div>
          ) : (
            <p className="mt-3 border border-charcoal/15 bg-white px-4 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
              <StatusPill tone="muted">Hidden by default</StatusPill>{" "}
              <span className="ml-2">
                {unverified.length} record{unverified.length === 1 ? "" : "s"} cannot be
                verified with the data on file.
              </span>
            </p>
          )}
        </section>
      </div>

      {rejected.length > 0 ? (
        <p className="mt-6 border border-charcoal/15 bg-white px-4 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
          {rejected.length} record{rejected.length === 1 ? "" : "s"}{" "}
          {rejected.length === 1 ? "was" : "were"} rejected by the rules and{" "}
          {rejected.length === 1 ? "is" : "are"} listed below for investigation.{" "}
          {rejected.length === 1 ? "It is not a match." : "They are not matches."}
        </p>
      ) : null}
    </div>
  );
}
