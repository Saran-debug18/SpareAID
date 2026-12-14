"use client";

import { useMemo, useState } from "react";
import { Search, TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { Panel } from "@/components/app/panel";
import { StatusPill } from "@/components/app/status-pill";
import { demoInventory, type InventoryRecord } from "@/lib/spareaid-data";

function available(record: InventoryRecord) {
  return Math.max(record.quantity - record.reserved, 0);
}

export function InventoryBrowser() {
  const [query, setQuery] = useState("");
  const [maker, setMaker] = useState("all");
  const [needsCheck, setNeedsCheck] = useState(false);

  const makers = useMemo(
    () => Array.from(new Set(demoInventory.map((record) => record.manufacturer))).sort(),
    [],
  );

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return demoInventory.filter((record) => {
      if (needsCheck && !record.stale) return false;
      if (maker !== "all" && record.manufacturer !== maker) return false;
      if (!term) return true;
      return [record.designation, record.manufacturer, record.bin, record.id]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [query, maker, needsCheck]);

  const staleCount = demoInventory.filter((record) => record.stale).length;

  return (
    <Panel
      title="Inventory records"
      meta="Your inventory only · demo values"
      bodyClassName="p-0"
      action={
        <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          {rows.length} of {demoInventory.length} shown
        </span>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-charcoal/10 px-3 py-2.5 sm:px-4">
        <div className="relative min-w-[10rem] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-charcoal/35"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search designation, maker or bin"
            aria-label="Search inventory"
            className="w-full border border-charcoal/20 bg-white py-2 pl-8 pr-2.5 text-[12px] text-charcoal placeholder:text-charcoal/35 focus:border-charcoal focus:outline-none"
          />
        </div>

        <select
          value={maker}
          onChange={(event) => setMaker(event.target.value)}
          aria-label="Filter by manufacturer"
          className="border border-charcoal/20 bg-white px-2.5 py-2 font-mono text-[9px] uppercase tracking-label text-charcoal/70 focus:border-charcoal focus:outline-none"
        >
          <option value="all">All makers</option>
          {makers.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setNeedsCheck((value) => !value)}
          aria-pressed={needsCheck}
          className={`inline-flex items-center gap-2 border px-2.5 py-2 font-mono text-[9px] uppercase tracking-label transition-colors ${
            needsCheck
              ? "border-charcoal bg-charcoal text-ivory"
              : "border-charcoal/20 bg-white text-charcoal/60 hover:border-charcoal/50"
          }`}
        >
          <TriangleAlert aria-hidden="true" className="h-3 w-3" />
          Needs check
          <span className={needsCheck ? "text-safety" : "text-charcoal/35"}>
            {String(staleCount).padStart(2, "0")}
          </span>
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title="No matching record"
            copy="Change the search term, clear the maker filter or turn off the check filter."
            action={
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setMaker("all");
                  setNeedsCheck(false);
                }}
                className="font-mono text-[9px] uppercase tracking-label text-safety-ink underline underline-offset-4"
              >
                Clear filters
              </button>
            }
          />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <caption className="sr-only">
                Demo inventory with recorded, reserved and available quantities.
              </caption>
              <thead>
                <tr className="border-b border-charcoal/20 bg-ivory/70">
                  {[
                    "Part designation",
                    "Recorded",
                    "Reserved",
                    "Available",
                    "Last update",
                    "Bin",
                    "Status",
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
                {rows.map((record) => (
                  <tr
                    key={record.id}
                    className={`transition-colors hover:bg-ivory/60 ${
                      record.stale ? "bg-safety/[0.04]" : ""
                    }`}
                  >
                    <td className="px-4 py-3 pl-5 align-top">
                      <p className="font-mono text-[11px] uppercase tracking-label text-charcoal">
                        {record.designation}
                      </p>
                      <p className="mt-1 text-[10px] text-charcoal/45">
                        {record.manufacturer} · {record.condition} · {record.id}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] tabular-nums">
                      {record.quantity}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] tabular-nums text-charcoal/50">
                      {record.reserved}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] font-medium tabular-nums">
                      {available(record)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[9px] uppercase tracking-label text-charcoal/50">
                      {record.updatedAt}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[9px] uppercase tracking-label text-charcoal/50">
                      {record.bin}
                    </td>
                    <td className="px-4 py-3 pr-5 align-top text-right">
                      {record.stale ? (
                        <div>
                          <StatusPill tone="solid">Needs check</StatusPill>
                          <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                            {record.checkReason}
                          </p>
                        </div>
                      ) : (
                        <StatusPill tone="neutral">Current</StatusPill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-charcoal/10 xl:hidden">
            {rows.map((record) => (
              <li
                key={record.id}
                className={`px-4 py-3.5 ${record.stale ? "bg-safety/[0.04]" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] uppercase tracking-label">
                      {record.designation}
                    </p>
                    <p className="mt-1 text-[10px] text-charcoal/45">
                      {record.manufacturer} · bin {record.bin}
                    </p>
                  </div>
                  {record.stale ? (
                    <StatusPill tone="solid">Needs check</StatusPill>
                  ) : (
                    <StatusPill tone="neutral">Current</StatusPill>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
                  <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                    Recorded{" "}
                    <span className="text-charcoal">{record.quantity}</span>
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                    Reserved{" "}
                    <span className="text-charcoal">{record.reserved}</span>
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                    Available{" "}
                    <span className="text-charcoal">{available(record)}</span>
                  </span>
                </div>

                <p className="mt-2 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                  Updated {record.updatedAt}
                  {record.stale && record.checkReason ? ` · ${record.checkReason}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
