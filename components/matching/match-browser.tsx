"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Lock, ShieldAlert } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { MatchCard } from "@/components/matching/match-card";
import {
  tierMeta,
  type MatchRecord,
  type MatchSet,
  type Tier,
} from "@/lib/spareaid-data";

const tierOrder: Tier[] = ["T1", "T2", "T3", "T4"];

export function MatchBrowser({ set }: { set: MatchSet }) {
  const [availableOnly, setAvailableOnly] = useState(false);
  const [nearOnly, setNearOnly] = useState(false);
  const [hideUsed, setHideUsed] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [t3Open, setT3Open] = useState(false);

  const filtered = useMemo(() => {
    return set.matches.filter((match) => {
      if (availableOnly && match.quantity < set.quantity) return false;
      if (nearOnly && match.distanceKm > 30) return false;
      if (hideUsed && match.condition === "Used") return false;
      return true;
    });
  }, [set, availableOnly, nearOnly, hideUsed]);

  const byTier = (tier: Tier) => filtered.filter((match) => match.tier === tier);
  const filtersActive = availableOnly || nearOnly || hideUsed;
  const t3Matches = set.matches.filter((match) => match.tier === "T3");
  const t3Filtered = byTier("T3");

  const differences = useMemo(() => {
    const seen = new Set<string>();
    const list: { label: string; requested: string; candidate: string }[] = [];
    for (const match of t3Matches) {
      for (const attribute of match.attributes) {
        if (attribute.result === "differs" && !seen.has(attribute.label)) {
          seen.add(attribute.label);
          list.push({
            label: attribute.label,
            requested: attribute.requested,
            candidate: attribute.candidate,
          });
        }
      }
    }
    return list;
  }, [t3Matches]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border border-charcoal/15 bg-white px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            Filter
          </span>
          {[
            {
              label: `Quantity ≥ ${set.quantity}`,
              checked: availableOnly,
              toggle: () => setAvailableOnly((value) => !value),
            },
            {
              label: "Within 30 km",
              checked: nearOnly,
              toggle: () => setNearOnly((value) => !value),
            },
            {
              label: "New or refurbished",
              checked: hideUsed,
              toggle: () => setHideUsed((value) => !value),
            },
          ].map((item) => (
            <label
              key={item.label}
              className="flex cursor-pointer items-center gap-2 font-mono text-[9px] uppercase tracking-label text-charcoal/65"
            >
              <input
                type="checkbox"
                checked={item.checked}
                onChange={item.toggle}
                className="h-3 w-3 accent-charcoal"
              />
              {item.label}
            </label>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
            {filtered.length} of {set.matches.length} shown
          </span>
          {filtersActive ? (
            <button
              type="button"
              onClick={() => {
                setAvailableOnly(false);
                setNearOnly(false);
                setHideUsed(false);
              }}
              className="font-mono text-[9px] uppercase tracking-label text-safety-ink underline decoration-safety-ink/40 underline-offset-4"
            >
              Reset
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-8 space-y-8">
        {tierOrder.map((tier) => {
          const matches = byTier(tier);
          const all = set.matches.filter((match) => match.tier === tier);
          const meta = tierMeta[tier];

          return (
            <section key={tier} id={tier.toLowerCase()} aria-labelledby={`${tier}-heading`}>
              <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-charcoal/25 pb-2">
                <div className="flex items-baseline gap-3">
                  <span
                    className={`font-mono text-[10px] tracking-label ${
                      tier === "T1" ? "text-safety-ink" : "text-charcoal/40"
                    }`}
                  >
                    {meta.code}
                  </span>
                  <h2
                    id={`${tier}-heading`}
                    className="font-display text-xl uppercase leading-none tracking-wide sm:text-2xl"
                  >
                    {meta.label}
                  </h2>
                </div>
                <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                  {all.length} record{all.length === 1 ? "" : "s"} ·{" "}
                  {matches.length} shown
                </p>
              </header>
              <p className="mt-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/40">
                {meta.rule}
              </p>

              {tier === "T3" ? (
                <div className="mt-3">
                  {!t3Open ? (
                    <div className="border border-dashed border-safety-ink/45 bg-safety/[0.04] px-4 py-4 sm:px-5">
                      <div className="flex items-start gap-3">
                        <Lock
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-safety-ink"
                          strokeWidth={1.75}
                        />
                        <div className="min-w-0">
                          <p className="font-mono text-[9px] uppercase tracking-label text-safety-ink">
                            Hidden by default
                          </p>
                          <p className="mt-1.5 max-w-xl text-[12px] leading-relaxed text-charcoal/65">
                            {t3Matches.length} candidate
                            {t3Matches.length === 1 ? "" : "s"} fit the physical
                            envelope but differ from the request. They stay out of the
                            ranked list until an engineer accepts the difference.
                          </p>

                          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5">
                            {differences.map((difference) => (
                              <div
                                key={difference.label}
                                className="flex items-baseline gap-2"
                              >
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
                              I acknowledge the attribute differences and want to see
                              the qualified candidate.
                            </span>
                          </label>

                          <button
                            type="button"
                            disabled={!acknowledged}
                            onClick={() => setT3Open(true)}
                            aria-expanded={false}
                            className={`${btn.dark} mt-3 disabled:cursor-not-allowed disabled:border-charcoal/20 disabled:bg-charcoal/10 disabled:text-charcoal/35`}
                          >
                            Show qualified alternative
                            <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-3 border border-safety-ink/40 bg-safety/[0.05] px-3 py-2.5">
                        <p className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                          <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5" />
                          Approval required · not auto-recommended
                        </p>
                        <button
                          type="button"
                          onClick={() => setT3Open(false)}
                          className="inline-flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/55 hover:text-charcoal"
                        >
                          Hide again
                          <ArrowUp aria-hidden="true" className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="mt-3 space-y-3">
                        {t3Filtered.length > 0 ? (
                          t3Filtered.map((match: MatchRecord) => (
                            <MatchCard
                              key={match.id}
                              match={match}
                              requestedQty={set.quantity}
                            />
                          ))
                        ) : (
                          <p className="border border-charcoal/15 bg-white px-4 py-5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                            No qualified candidate passes the active filters.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  {matches.length > 0 ? (
                    matches.map((match: MatchRecord, index) => (
                      <MatchCard
                        key={match.id}
                        match={match}
                        requestedQty={set.quantity}
                        position={tier === "T4" ? undefined : index + 1}
                      />
                    ))
                  ) : (
                    <p className="border border-dashed border-charcoal/25 bg-white px-4 py-5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                      {all.length === 0
                        ? "No candidate reached this tier in the demo match set."
                        : "No candidate in this tier passes the active filters."}
                    </p>
                  )}
                </div>
              )}

              {tier === "T4" ? (
                <p className="mt-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35">
                  Not ranked. Never used as a recommendation. Check the marking in
                  person before any offer is discussed.
                </p>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
