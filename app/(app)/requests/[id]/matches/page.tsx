import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { PageHead } from "@/components/app/page-head";
import { Panel } from "@/components/app/panel";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import { MatchBrowser } from "@/components/matching/match-browser";
import { RejectedCandidates } from "@/components/matching/rejected-candidates";
import {
  demoRequests,
  matchSets,
  tierMeta,
  type Tier,
} from "@/lib/spareaid-data";

type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const set = matchSets[id.toUpperCase()];
  return {
    title: set ? `Matches for ${set.designation}` : "Match results",
  };
}

const tierOrder: Tier[] = ["T1", "T2", "T3", "T4"];

export default async function MatchesPage({ params }: PageProps) {
  const { id } = await params;
  const requestId = decodeURIComponent(id).toUpperCase();
  const set = matchSets[requestId];
  const request = demoRequests.find((item) => item.id === requestId);

  if (!set) {
    return (
      <div>
        <PageHead
          eyebrow={`Request / ${requestId} / Demo environment`}
          title="NO MATCH SET IN THIS DEMO"
          description="This build includes one complete, illustrative match set: request SR-2418 for part 6205-2RS."
          actions={
            <Link href="/requests" className={btn.outline}>
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
              My requests
            </Link>
          }
        />

        <Panel title="What this means" meta="Frontend milestone">
          <p className="max-w-2xl text-sm leading-relaxed text-charcoal/65">
            {request
              ? `Request ${requestId} (${request.designation}) exists in the demo register, but its match records are not part of this build.`
              : `Request ${requestId} is not in the demo register.`}{" "}
            No live lookup ran, so there is no result to show. Open SR-2418 to see the
            four match tiers and the rejected candidate.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/requests/SR-2418/matches" className={btn.solid}>
              Open demo match set
            </Link>
            <Link href="/requests/new" className={btn.outline}>
              Find a spare
            </Link>
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div>
      <PageHead
        eyebrow={`Request ${set.requestId} / Demo environment`}
        title={`MATCHES FOR ${set.designation}`}
        description="Four match tiers from fixed engineering rules. Every candidate shows what matched, what differed and why."
        actions={
          <>
            <Link href="/requests" className={btn.outline}>
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
              Requests
            </Link>
            <Link href="/verification" className={btn.solid}>
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
              Physical checks
            </Link>
          </>
        }
        meta={[
          { label: "Requested quantity", value: `${set.quantity} pcs` },
          { label: "Raised", value: set.requestedAt },
          { label: "Rule set", value: set.ruleSet },
          {
            label: "Candidates",
            value: `${set.matches.length} listed · ${set.rejected.length} rejected`,
          },
        ]}
      />

      <DemoNote className="mb-4" tone="accent">
        Demo match output. Holders, records and cross-reference documents are
        illustrative. No supplier lookup or document extraction ran.
      </DemoNote>

      <dl className="grid grid-cols-2 gap-px border border-charcoal/15 bg-charcoal/15 sm:grid-cols-4">
        {tierOrder.map((tier) => {
          const count = set.matches.filter((match) => match.tier === tier).length;
          return (
            <div key={tier} className="bg-white px-4 py-3.5">
              <dt className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-[9px] tracking-label text-charcoal/40">
                  {tier}
                </span>
                <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                  {tier === "T4" ? "Not ranked" : tier === "T3" ? "Approval" : "Ranked"}
                </span>
              </dt>
              <dd className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="font-display text-2xl uppercase leading-none tracking-wide">
                  {tierMeta[tier].short}
                </span>
                <span className="font-display text-2xl leading-none tracking-tightest text-charcoal/70">
                  {String(count).padStart(2, "0")}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>

      <div className="mt-6">
        <MatchBrowser set={set} />
      </div>

      <div className="mt-8">
        <RejectedCandidates candidates={set.rejected} />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 pt-4">
        <p className="max-w-xl font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
          Rules run before any ranking. A similarity score never skips an envelope
          check. All records are demo records.
        </p>
        <div className="flex gap-2">
          <Link href="/verification" className={btn.outline}>
            Verification queue
          </Link>
          <Link href="/reservations" className={btn.dark}>
            Reservations
          </Link>
        </div>
      </div>
    </div>
  );
}
