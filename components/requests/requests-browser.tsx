"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { Panel } from "@/components/app/panel";
import { StatusPill } from "@/components/app/status-pill";
import { dimensionLabel, formatDate } from "@/components/inventory/types";

export type RequestRow = {
  id: string;
  reference: string;
  designation: string;
  manufacturer: string | null;
  boreMm: number | null;
  outerDiameterMm: number | null;
  widthMm: number | null;
  quantity: number;
  urgency: string;
  status: string;
  machineLine: string | null;
  createdAt: string;
  updatedAt: string;
};

const urgencyLabel: Record<string, string> = {
  LINE_STOPPED: "Line stopped",
  PLANNED_MAINTENANCE: "Planned maintenance",
  STOCK_TOP_UP: "Stock top-up",
};

const statusLabel: Record<string, string> = {
  DRAFT: "Draft",
  SOURCING: "Sourcing",
  VERIFYING: "Verifying",
  RESERVED: "Reserved",
  FULFILLED: "Fulfilled",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

type FilterId = "all" | "open" | "line-stopped";

export function RequestsBrowser({ rows }: { rows: RequestRow[] }) {
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(
    () => ({
      all: rows.length,
      open: rows.filter((r) => r.status === "SOURCING" || r.status === "VERIFYING" || r.status === "DRAFT").length,
      "line-stopped": rows.filter((r) => r.urgency === "LINE_STOPPED").length,
    }),
    [rows],
  );

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "open" && !(r.status === "SOURCING" || r.status === "VERIFYING" || r.status === "DRAFT")) return false;
      if (filter === "line-stopped" && r.urgency !== "LINE_STOPPED") return false;
      if (!term) return true;
      return [r.designation, r.reference, r.manufacturer ?? "", r.machineLine ?? ""].join(" ").toLowerCase().includes(term);
    });
  }, [rows, filter, query]);

  const hasDimensions = (r: RequestRow) =>
    r.boreMm !== null || r.outerDiameterMm !== null || r.widthMm !== null;

  const filters: { id: FilterId; label: string }[] = [
    { id: "all", label: "All" },
    { id: "open", label: "Open" },
    { id: "line-stopped", label: "Line stopped" },
  ];

  return (
    <Panel
      title="Request register"
      meta="Live PostgreSQL · open a request for its matches"
      bodyClassName="p-0"
      action={
        <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">{visible.length} shown</span>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-charcoal/10 px-4 py-2.5 sm:px-5">
        {filters.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={active}
              className={`border px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label transition-colors ${active ? "border-charcoal bg-charcoal text-ivory" : "border-charcoal/20 bg-white text-charcoal/55 hover:border-charcoal/50 hover:text-charcoal"}`}
            >
              {f.label}
              <span className={`ml-1.5 ${active ? "text-safety" : "text-charcoal/35"}`}>{String(counts[f.id]).padStart(2, "0")}</span>
            </button>
          );
        })}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search designation or reference"
          aria-label="Search requests"
          className="min-w-[10rem] flex-1 border border-charcoal/20 bg-white px-2.5 py-1.5 text-[12px] focus:border-charcoal focus:outline-none"
        />
      </div>

      {visible.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title={rows.length === 0 ? "No requests yet" : "No requests match"}
            copy={rows.length === 0 ? "Create the first request. It is stored in PostgreSQL and opens the real matching API." : "Change the filter or search term."}
          />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <caption className="sr-only">Live spare requests with dimensions, quantity and status.</caption>
              <thead>
                <tr className="border-b border-charcoal/20 bg-ivory/70">
                  {["Request", "Part designation", "Dimensions", "Qty", "Status", "Action"].map((h, i) => (
                    <th key={h} scope="col" className={`whitespace-nowrap px-4 py-2.5 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/50 ${i === 0 ? "pl-5" : ""} ${i === 5 ? "pr-5 text-right" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {visible.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-ivory/60">
                    <td className="px-4 py-3.5 pl-5 align-top">
                      <Link href={`/requests/${r.id}/matches`} className="font-mono text-[10px] uppercase tracking-label text-charcoal hover:text-safety-ink">{r.reference}</Link>
                      <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">{formatDate(r.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <p className="font-display text-lg uppercase leading-none tracking-wide">{r.designation}</p>
                      <p className="mt-1.5 text-[11px] text-charcoal/50">{r.manufacturer ?? "Any manufacturer"} · {(urgencyLabel[r.urgency] ?? r.urgency).toLowerCase()}{r.machineLine ? ` · ${r.machineLine}` : ""}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-top">
                      <span className="font-mono text-[11px] tabular-nums text-charcoal">{dimensionLabel(r)}</span>
                      {!hasDimensions(r) ? (
                        <span className="mt-1 block font-mono text-[8px] uppercase tracking-label text-safety-ink">No dimensions stated · T1 blocked</span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 align-top text-sm tabular-nums">{String(r.quantity).padStart(2, "0")}<span className="ml-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">pcs</span></td>
                    <td className="px-4 py-3.5 align-top">
                      <StatusPill tone={r.status === "SOURCING" ? "neutral" : "muted"}>{statusLabel[r.status] ?? r.status}</StatusPill>
                      <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/40">Updated {formatDate(r.updatedAt)}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 pr-5 align-top text-right">
                      <Link href={`/requests/${r.id}/matches`} className="inline-flex items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-ivory">
                        Matches <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-charcoal/10 md:hidden">
            {visible.map((r) => (
              <li key={r.id} className="px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">{r.reference} · {formatDate(r.createdAt)}</p>
                    <p className="mt-1.5 font-display text-xl uppercase leading-none tracking-wide">{r.designation}</p>
                    <p className="mt-1 text-[11px] text-charcoal/50">{dimensionLabel(r)} · {r.quantity} pcs</p>
                  </div>
                  <StatusPill tone="neutral">{statusLabel[r.status] ?? r.status}</StatusPill>
                </div>
                <div className="mt-3">
                  <Link href={`/requests/${r.id}/matches`} className="inline-flex items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label">
                    Open matches <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
