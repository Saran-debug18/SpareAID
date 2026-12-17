import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { PageHead } from "@/components/app/page-head";
import { Panel } from "@/components/app/panel";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import { MatchBrowser } from "@/components/matching/match-browser";
import { RejectedCandidates } from "@/components/matching/rejected-candidates";
import { tierMeta, tierOrder } from "@/components/matching/tier-meta";
import type { MatchesDto } from "@/src/lib/matching-service/dto";
import { requirePageUser } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { getAuthorizedMatches } from "~/lib/matching-service/authorized";
import {
  MatchRequestNotFoundError,
  MatchServiceInputError,
} from "~/lib/matching-service/service";
import { requestIdParamsSchema } from "~/lib/validation/match";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Match results" };
export const dynamic = "force-dynamic";

type LoadResult =
  | { ok: true; data: MatchesDto; role: string }
  | { ok: false; status: number; code: string; message: string };

/**
 * Load live matches from the API.
 *
 * The page uses the real API route instead of the service directly, so the
 * browser and the server see the same response shape. When the API fails, the
 * page shows the error. It never falls back to demo data.
 */
async function loadMatches(requestId: string): Promise<LoadResult> {
  const user = await requirePageUser(`/requests/${encodeURIComponent(requestId)}/matches`);
  const parsed = requestIdParamsSchema.safeParse({ id: requestId });
  if (!parsed.success) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION_ERROR",
      message: "The request id is invalid.",
    };
  }

  try {
    const res = await getAuthorizedMatches(getDb(), user, parsed.data.id);
    if (!res.ok) return res;
    return { ok: true, data: res.data, role: user.role };
  } catch (error) {
    if (error instanceof MatchRequestNotFoundError) {
      return {
        ok: false,
        status: 404,
        code: "NOT_FOUND",
        message: "No spare request exists with this id.",
      };
    }
    if (error instanceof MatchServiceInputError) {
      return {
        ok: false,
        status: 422,
        code: "VALIDATION_ERROR",
        message: error.message,
      };
    }
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message:
        "The matching API could not be reached. No result is shown and no stock was held.",
    };
  }
}

function urgencyLabel(urgency: string): string {
  switch (urgency) {
    case "LINE_STOPPED":
      return "Line stopped";
    case "PLANNED_MAINTENANCE":
      return "Planned maintenance";
    case "STOCK_TOP_UP":
      return "Stock top-up";
    default:
      return urgency;
  }
}

function ErrorPanel({ requestId, result }: { requestId: string; result: Exclude<LoadResult, { ok: true }> }) {
  const notFound = result.status === 404;
  const invalid = result.status === 422;
  const denied = result.status === 403 || result.status === 401;

  return (
    <div>
      <PageHead
        eyebrow={`Request / ${requestId} / Live matching`}
        title={
          denied
            ? "NOT AUTHORIZED"
            : notFound
              ? "REQUEST NOT FOUND"
              : invalid
                ? "REQUEST CANNOT BE CLASSIFIED"
                : "MATCHING UNAVAILABLE"
        }
        description={
          denied
            ? "This request belongs to another account, or your role cannot open matches."
            : notFound
              ? "No spare request exists with this id."
              : "The matching API did not return a result."
        }
        actions={
          <Link href="/requests" className={btn.outline}>
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            My requests
          </Link>
        }
      />

      <Panel title="What happened" meta={`HTTP ${result.status} · ${result.code}`}>
        <p className="max-w-2xl text-sm leading-relaxed text-charcoal/70">
          {result.message}
        </p>
        <p className="mt-3 max-w-2xl text-[12px] leading-relaxed text-charcoal/55">
          No demo data is used as a fallback. No stock was reserved and no holder
          was contacted.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {!denied ? (
            <Link href={`/requests/${encodeURIComponent(requestId)}/matches`} className={btn.dark}>
              Try again
            </Link>
          ) : null}
          <Link href="/requests" className={btn.outline}>
            My requests
          </Link>
          {!denied ? (
            <Link href="/requests/new" className={btn.outline}>
              Find a spare
            </Link>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

export default async function MatchesPage({ params }: PageProps) {
  const { id } = await params;
  const requestId = decodeURIComponent(id);
  const result = await loadMatches(requestId);

  if (!result.ok) {
    return <ErrorPanel requestId={requestId} result={result} />;
  }

  const data = result.data;
  const tierCounts = {
    T1: data.tiers.matches.filter((candidate) => candidate.tier === "T1").length,
    T2: data.tiers.matches.filter((candidate) => candidate.tier === "T2").length,
    T3:
      data.tiers.matches.filter((candidate) => candidate.tier === "T3").length +
      data.tiers.pendingAcknowledgement.length,
    T4: data.tiers.unverified.length,
  };

  return (
    <div>
      <PageHead
        eyebrow={`Request ${data.request.reference} / Live matching`}
        title={`MATCHES FOR ${data.request.designation}`}
        description="Candidates come from live PostgreSQL inventory and the approved MA-1.2 rules. Every candidate shows what matched, what differed and where each value came from."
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
          { label: "Requested quantity", value: `${data.request.quantity} pcs` },
          { label: "Urgency", value: urgencyLabel(data.request.urgency) },
          { label: "Rule set", value: data.ruleSetVersion },
          {
            label: "Candidates",
            value: `${data.counts.matches + data.counts.pendingAcknowledgement} ranked or waiting · ${data.counts.rejected} rejected`,
          },
        ]}
      />

      <DemoNote className="mb-4" tone="accent">
        Live match output. T1 means the stated attributes agree. It is not a
        physical interchangeability check. Eligible ranked matches (T1, T2, and
        acknowledged T3) can be held for 30 minutes directly from their card;
        T4 and rejected candidates cannot be reserved.
      </DemoNote>

      <Panel title="Request details as stored" meta="Dimensions are shown exactly as recorded" className="mb-4" bodyClassName="p-0">
        <dl className="grid grid-cols-2 gap-px bg-charcoal/10 sm:grid-cols-5">
          {[
            { label: "Bore", value: data.request.dimensions.boreMm },
            { label: "Outer diameter", value: data.request.dimensions.outerDiameterMm },
            { label: "Width", value: data.request.dimensions.widthMm },
          ].map((dim) => (
            <div key={dim.label} className="bg-white px-4 py-3">
              <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">{dim.label} (mm)</dt>
              <dd className="mt-1 font-mono text-[13px] tabular-nums text-charcoal">
                {dim.value === null ? <span className="text-safety-ink">Not stated</span> : `${dim.value} mm`}
              </dd>
            </div>
          ))}
          <div className="bg-white px-4 py-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">Manufacturer</dt>
            <dd className="mt-1 text-[13px] text-charcoal">{data.request.manufacturer ?? "Any"}</dd>
          </div>
          <div className="bg-white px-4 py-3">
            <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">Machine / line</dt>
            <dd className="mt-1 text-[13px] text-charcoal">{data.request.machineLine ?? "—"}</dd>
          </div>
        </dl>
        {data.request.dimensions.boreMm === null || data.request.dimensions.outerDiameterMm === null || data.request.dimensions.widthMm === null ? (
          <p className="border-t border-charcoal/10 bg-safety/[0.05] px-4 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-safety-ink">
            A dimension is not stated on this request. Candidates that need it cannot reach T1 and may be T4.
          </p>
        ) : null}
      </Panel>

      <dl className="grid grid-cols-2 gap-px border border-charcoal/15 bg-charcoal/15 sm:grid-cols-4">
        {tierOrder.map((tier) => (
          <div key={tier} className="bg-white px-4 py-3.5">
            <dt className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-[9px] tracking-label text-charcoal/40">{tier}</span>
              <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                {tierMeta[tier].ranked}
              </span>
            </dt>
            <dd className="mt-1.5 flex items-baseline justify-between gap-2">
              <span className="font-display text-2xl uppercase leading-none tracking-wide">
                {tierMeta[tier].short}
              </span>
              <span className="font-display text-2xl leading-none tracking-tightest text-charcoal/70">
                {String(tierCounts[tier]).padStart(2, "0")}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-charcoal/15 bg-white px-3 py-2.5 sm:px-4">
        <p className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
          Eligible stock {data.counts.eligibleInventory} · stale {data.counts.stale} ·
          excluded unavailable {data.counts.excludedUnavailable} · excluded inactive
          holder {data.counts.excludedInactiveHolder}
        </p>
        <p className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
          Freshness limit {data.policy.staleAfterDays} days · T3 needs acknowledgement
        </p>
      </div>

      {data.warnings.length > 0 ? (
        <div className="mt-3 border border-safety-ink/40 bg-safety/[0.06] px-3 py-2.5">
          <p className="font-mono text-[8px] uppercase tracking-label text-safety-ink">
            Engine warnings
          </p>
          <ul className="mt-1 space-y-0.5 text-[11px] leading-relaxed text-charcoal/65">
            {data.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-6">
        <MatchBrowser requestId={data.request.id} initial={data} />
      </div>

      <div className="mt-8">
        <RejectedCandidates candidates={data.tiers.rejected} />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 pt-4">
        <p className="max-w-xl font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
          Rules run before any ranking. T4 is never ranked. Rejected candidates are
          not matches. Stock is not held by this page.
        </p>
        <div className="flex gap-2">
          {result.role !== "ENGINEER" ? (
            <Link href="/inventory" className={btn.outline}>
              Inventory
            </Link>
          ) : (
            <Link href="/reservations" className={btn.outline}>
              Reservations
            </Link>
          )}
          <Link href="/requests" className={btn.outline}>
            Requests
          </Link>
        </div>
      </div>
    </div>
  );
}
