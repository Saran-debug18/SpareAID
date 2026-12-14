import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import {
  requestStatusLabel,
  tierMeta,
  verificationSummaryLabel,
  type RequestRecord,
  type VerificationSummary,
} from "@/lib/spareaid-data";

const verificationTone: Record<VerificationSummary, PillTone> = {
  confirmed: "positive",
  pending: "pending",
  mixed: "neutral",
  clarification: "neutral",
  none: "muted",
};

function MatchCell({ request }: { request: RequestRecord }) {
  if (!request.tier) {
    return (
      <div>
        <StatusPill tone="pending">Searching</StatusPill>
        <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
          No tier yet
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-label text-charcoal">
        {request.tier} · {tierMeta[request.tier].short}
      </p>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
        {tierMeta[request.tier].code === "T1" ? "Rule-approved" : "Review required"}
      </p>
    </div>
  );
}

export function RequestTable({
  rows,
  tableFrom = "md",
}: {
  rows: RequestRecord[];
  tableFrom?: "md" | "xl";
}) {
  const tableVisibility = tableFrom === "xl" ? "hidden xl:block" : "hidden md:block";
  const cardVisibility = tableFrom === "xl" ? "xl:hidden" : "md:hidden";

  return (
    <>
      <div className={`${tableVisibility} overflow-x-auto`}>
        <table className="w-full min-w-[680px] border-collapse text-left">
          <caption className="sr-only">
            Active sourcing requests with quantity, match tier and verification state.
          </caption>
          <thead>
            <tr className="border-b border-charcoal/20 bg-ivory/70">
              {[
                "Request",
                "Part designation",
                "Qty",
                "Match",
                "Verification",
                "Last updated",
                "Action",
              ].map((heading, index) => (
                <th
                  key={heading}
                  scope="col"
                  className={`whitespace-nowrap px-4 py-2.5 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/50 ${
                    index === 0 ? "pl-5" : ""
                  } ${index === 6 ? "pr-5 text-right" : ""}`}
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal/10">
            {rows.map((request) => (
              <tr key={request.id} className="transition-colors hover:bg-ivory/60">
                <td className="h-full px-4 py-3.5 pl-5 align-top">
                  <Link
                    href={`/requests/${request.id}/matches`}
                    className="font-mono text-[10px] uppercase tracking-label text-charcoal hover:text-safety-ink"
                  >
                    {request.id}
                  </Link>
                  <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                    {request.line}
                  </p>
                </td>
                <td className="px-4 py-3.5 align-top">
                  <p className="font-display text-lg uppercase leading-none tracking-wide">
                    {request.designation}
                  </p>
                  <p className="mt-1.5 text-[11px] text-charcoal/50">
                    {request.manufacturer ?? "Any manufacturer"} ·{" "}
                    {request.urgency.toLowerCase()}
                  </p>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 align-top text-sm tabular-nums">
                  {String(request.quantity).padStart(2, "0")}
                  <span className="ml-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                    pcs
                  </span>
                </td>
                <td className="px-4 py-3.5 align-top">
                  <MatchCell request={request} />
                </td>
                <td className="px-4 py-3.5 align-top">
                  <StatusPill
                    tone={verificationTone[request.verification]}
                    className="whitespace-nowrap"
                  >
                    {verificationSummaryLabel(
                      request.verification,
                      request.holderCount,
                    )}
                  </StatusPill>
                  <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                    {requestStatusLabel(request.status)}
                  </p>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 align-top font-mono text-[10px] uppercase tracking-label text-charcoal/55">
                  {request.updatedAt}
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 pr-5 align-top text-right">
                  <Link
                    href={`/requests/${request.id}/matches`}
                    className="inline-flex items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-ivory"
                  >
                    Open
                    <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className={`divide-y divide-charcoal/10 ${cardVisibility}`}>
        {rows.map((request) => (
          <li key={request.id} className="px-4 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                  {request.id} · {request.line}
                </p>
                <p className="mt-1.5 font-display text-xl uppercase leading-none tracking-wide">
                  {request.designation}
                </p>
              </div>
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-charcoal">
                {String(request.quantity).padStart(2, "0")} pcs
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StatusPill tone={request.tier ? "solid" : "pending"}>
                {request.tier ? `${request.tier} · ${tierMeta[request.tier].short}` : "Searching"}
              </StatusPill>
              <StatusPill tone={verificationTone[request.verification]}>
                {verificationSummaryLabel(request.verification, request.holderCount)}
              </StatusPill>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                Updated {request.updatedAt}
              </p>
              <Link
                href={`/requests/${request.id}/matches`}
                className="inline-flex items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label"
              >
                Open
                <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
