"use client";

import { useMemo, useState } from "react";
import { Panel } from "@/components/app/panel";
import { EmptyState } from "@/components/app/empty-state";
import { RequestTable } from "@/components/requests/request-table";
import { demoRequests, type RequestStatus } from "@/lib/spareaid-data";

type FilterId = "all" | "open" | "verifying" | "reserved" | "closed";

const filters: { id: FilterId; label: string; match: (status: RequestStatus) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  {
    id: "open",
    label: "Open",
    match: (status) => status === "sourcing" || status === "verifying",
  },
  { id: "verifying", label: "Verifying", match: (status) => status === "verifying" },
  { id: "reserved", label: "Reserved", match: (status) => status === "reserved" },
  { id: "closed", label: "Closed", match: (status) => status === "closed" },
];

export function RequestsBrowser() {
  const [filter, setFilter] = useState<FilterId>("all");

  const rows = useMemo(() => {
    const active = filters.find((item) => item.id === filter) ?? filters[0];
    return demoRequests.filter((request) => active.match(request.status));
  }, [filter]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        filters.map((item) => [
          item.id,
          demoRequests.filter((request) => item.match(request.status)).length,
        ]),
      ) as Record<FilterId, number>,
    [],
  );

  return (
    <Panel
      title="Request register"
      meta="All requests · illustrative demo data"
      bodyClassName="p-0"
      action={
        <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          {rows.length} shown
        </span>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-charcoal/10 px-4 py-2.5 sm:px-5">
        {filters.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              aria-pressed={active}
              className={`border px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label transition-colors ${
                active
                  ? "border-charcoal bg-charcoal text-ivory"
                  : "border-charcoal/20 bg-white text-charcoal/55 hover:border-charcoal/50 hover:text-charcoal"
              }`}
            >
              {item.label}
              <span
                className={`ml-1.5 ${active ? "text-safety" : "text-charcoal/35"}`}
              >
                {String(counts[item.id]).padStart(2, "0")}
              </span>
            </button>
          );
        })}
      </div>

      {rows.length > 0 ? (
        <RequestTable rows={rows} />
      ) : (
        <div className="p-4 sm:p-5">
          <EmptyState
            title="No requests in this state"
            copy="Choose another filter to see the demo requests."
          />
        </div>
      )}
    </Panel>
  );
}
