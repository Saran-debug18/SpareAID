import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import type { DashboardRequestItem } from "~/lib/console/queries";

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

function statusLabel(status: string): string {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "SOURCING":
      return "Sourcing";
    case "VERIFYING":
      return "Verifying";
    case "RESERVED":
      return "Reserved";
    case "FULFILLED":
      return "Fulfilled";
    case "CLOSED":
      return "Closed";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status;
  }
}

function verificationPill(request: DashboardRequestItem): {
  label: string;
  tone: PillTone;
} {
  if (!request.latestVerificationStatus) {
    return { label: "Not started", tone: "muted" };
  }
  switch (request.latestVerificationStatus) {
    case "CONFIRMED":
    case "PARTIALLY_AVAILABLE":
      return {
        label: `Confirmed (${request.verificationCount})`,
        tone: "positive",
      };
    case "PENDING":
      return { label: "Pending", tone: "pending" };
    case "UNAVAILABLE":
    case "NEEDS_CLARIFICATION":
    case "REJECTED":
      return {
        label: request.latestVerificationStatus.replaceAll("_", " "),
        tone: "negative",
      };
    default:
      return {
        label: request.latestVerificationStatus.replaceAll("_", " "),
        tone: "neutral",
      };
  }
}

function shortDate(iso: string): string {
  return `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")}Z`;
}

export function RequestTable({
  rows,
  tableFrom = "md",
}: {
  rows: DashboardRequestItem[];
  tableFrom?: "md" | "xl";
}) {
  const tableVisibility = tableFrom === "xl" ? "hidden xl:block" : "hidden md:block";
  const cardVisibility = tableFrom === "xl" ? "xl:hidden" : "md:hidden";

  if (rows.length === 0) {
    return (
      <p className="px-4 py-6 font-mono text-[9px] uppercase tracking-label text-charcoal/45 sm:px-5">
        No spare requests recorded yet. Use Find a spare to create one.
      </p>
    );
  }

  return (
    <>
      <div className={`${tableVisibility} overflow-x-auto`}>
        <table className="w-full min-w-[680px] border-collapse text-left">
          <caption className="sr-only">
            Recent spare requests with quantity, reservation state and verification status.
          </caption>
          <thead>
            <tr className="border-b border-charcoal/20 bg-ivory/70">
              {[
                "Request",
                "Part designation",
                "Qty",
                "Status / holds",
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
            {rows.map((request) => {
              const verif = verificationPill(request);
              return (
                <tr key={request.id} className="transition-colors hover:bg-ivory/60">
                  <td className="h-full px-4 py-3.5 pl-5 align-top">
                    <Link
                      href={`/requests/${encodeURIComponent(request.id)}/matches`}
                      className="font-mono text-[10px] uppercase tracking-label text-charcoal hover:text-safety-ink"
                    >
                      {request.reference}
                    </Link>
                    <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                      {request.machineLine ?? "—"}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <p className="font-display text-lg uppercase leading-none tracking-wide">
                      {request.designation}
                    </p>
                    <p className="mt-1.5 text-[11px] text-charcoal/50">
                      {request.manufacturer ?? "Any manufacturer"} ·{" "}
                      {urgencyLabel(request.urgency).toLowerCase()}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 align-top text-sm tabular-nums">
                    {String(request.quantity).padStart(2, "0")}
                    <span className="ml-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                      pcs
                    </span>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <StatusPill
                      tone={
                        request.activeReservationCount > 0
                          ? "solid"
                          : request.status === "FULFILLED"
                            ? "positive"
                            : "neutral"
                      }
                    >
                      {statusLabel(request.status)}
                    </StatusPill>
                    <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                      {request.activeReservationCount > 0
                        ? `${request.activeReservationCount} active hold`
                        : `${request.reservationCount} total hold${request.reservationCount === 1 ? "" : "s"}`}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <StatusPill tone={verif.tone} className="whitespace-nowrap">
                      {verif.label}
                    </StatusPill>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 align-top font-mono text-[10px] uppercase tracking-label text-charcoal/55">
                    {shortDate(request.updatedAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 pr-5 align-top text-right">
                    <Link
                      href={`/requests/${encodeURIComponent(request.id)}/matches`}
                      className="inline-flex items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-ivory"
                    >
                      Matches
                      <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className={`divide-y divide-charcoal/10 ${cardVisibility}`}>
        {rows.map((request) => {
          const verif = verificationPill(request);
          return (
            <li key={request.id} className="px-4 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                    {request.reference} · {request.machineLine ?? "—"}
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
                <StatusPill
                  tone={request.activeReservationCount > 0 ? "solid" : "neutral"}
                >
                  {statusLabel(request.status)}
                </StatusPill>
                <StatusPill tone={verif.tone}>{verif.label}</StatusPill>
              </div>

              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                  Updated {shortDate(request.updatedAt)}
                </p>
                <Link
                  href={`/requests/${encodeURIComponent(request.id)}/matches`}
                  className="inline-flex items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label"
                >
                  Matches
                  <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
