import Link from "next/link";
import {
  BadgeCheck,
  Clock3,
  FileWarning,
  MapPin,
  ShieldQuestion,
} from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { StatusPill } from "@/components/app/status-pill";
import { AttributeTable } from "@/components/matching/attribute-table";
import { tierMeta, type MatchRecord } from "@/lib/spareaid-data";

export function MatchCard({
  match,
  requestedQty,
  position,
}: {
  match: MatchRecord;
  requestedQty: number;
  position?: number;
}) {
  const short = match.quantity < requestedQty;
  const unverified = match.tier === "T4";

  return (
    <article
      className={`border bg-white ${
        unverified ? "border-charcoal/20 border-dashed" : "border-charcoal/20"
      }`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-charcoal/15 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-charcoal/25 font-mono text-[10px] tracking-label text-charcoal">
            {match.tier}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              {position ? (
                <span className="font-mono text-[9px] tracking-label text-charcoal/35">
                  {String(position).padStart(2, "0")}
                </span>
              ) : null}
              <h3 className="font-display text-2xl uppercase leading-none tracking-wide sm:text-[28px]">
                {match.designation}
              </h3>
            </div>
            <p className="mt-1.5 text-[11px] text-charcoal/55">
              {match.manufacturer} · {match.condition}
            </p>
          </div>
        </div>

        <div className="text-right">
          <p className="font-display text-2xl leading-none tracking-tightest">
            {match.quantity}
            <span className="ml-1 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
              pcs
            </span>
          </p>
          {short ? (
            <p className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-safety-ink">
              Below request
            </p>
          ) : (
            <p className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              In stock
            </p>
          )}
        </div>
      </header>

      <div className="grid border-b border-charcoal/10 sm:grid-cols-2 sm:divide-x sm:divide-charcoal/10">
        <dl className="space-y-2 px-4 py-3.5 sm:px-5">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Holder
            </dt>
            <dd className="font-mono text-[10px] uppercase tracking-label text-charcoal">
              {match.holder}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Location
            </dt>
            <dd className="flex items-center gap-1.5 text-right text-[11px] text-charcoal/70">
              <MapPin aria-hidden="true" className="h-3 w-3 shrink-0 text-charcoal/35" />
              {match.area}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Travel
            </dt>
            <dd className="flex items-center gap-1.5 text-[11px] text-charcoal/70">
              <Clock3 aria-hidden="true" className="h-3 w-3 text-charcoal/35" />
              {match.distanceKm} km · est. {match.travelMinutes} min
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Last inventory update
            </dt>
            <dd className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
              {match.updatedAt}
            </dd>
          </div>
        </dl>

        <div className="border-t border-charcoal/10 px-4 py-3.5 sm:border-t-0 sm:px-5">
          <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            Why this tier
          </p>
          <p className="mt-1.5 text-[12px] leading-snug text-charcoal">
            {match.verdict}
          </p>

          {match.evidence ? (
            <div className="mt-3 border border-charcoal/15 bg-ivory/60 px-2.5 py-2">
              <p className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                <BadgeCheck aria-hidden="true" className="h-3 w-3 text-safety-ink" />
                {match.evidence.title}
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-charcoal/50">
                {match.evidence.detail}
              </p>
              <p className="mt-1.5 font-mono text-[7px] uppercase tracking-label text-charcoal/35">
                Illustrative source / demo data
              </p>
            </div>
          ) : (
            <div className="mt-3 border border-dashed border-charcoal/25 px-2.5 py-2">
              <p className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                <FileWarning aria-hidden="true" className="h-3 w-3" />
                No source attached
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-charcoal/45">
                The claim cannot be traced. This record is not a recommendation.
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 py-3.5 sm:px-5">
        <AttributeTable
          attributes={match.attributes}
          caption={`Attribute comparison for ${match.designation} against the requested part.`}
        />
        <p className="mt-2.5 border-l-2 border-charcoal/15 pl-2.5 text-[11px] leading-relaxed text-charcoal/55">
          {match.note}
        </p>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/15 bg-ivory/40 px-4 py-2.5 sm:px-5">
        <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          Record {match.id} · {tierMeta[match.tier].short} · demo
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
            <Link
              href="/verification"
              className={`${btn.dark} px-3 py-2 text-[9px]`}
            >
              Request physical check
            </Link>
            <Link
              href="/reservations"
              className={`${btn.outline} px-3 py-2 text-[9px]`}
            >
              Reservations
            </Link>
          </div>
        )}
      </footer>
    </article>
  );
}
