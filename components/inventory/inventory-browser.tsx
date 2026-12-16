"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search, TriangleAlert } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { EmptyState } from "@/components/app/empty-state";
import { Panel } from "@/components/app/panel";
import { StatusPill } from "@/components/app/status-pill";
import { InventoryRecordForm } from "@/components/inventory/inventory-record-form";
import {
  conditionLabel,
  dimensionLabel,
  formatDate,
  type HolderSummary,
  type InventoryRecord,
  type PartCondition,
} from "@/components/inventory/types";

const selectClass =
  "border border-charcoal/20 bg-white px-2.5 py-2 font-mono text-[9px] uppercase tracking-label text-charcoal/70 focus:border-charcoal focus:outline-none";

function FreshnessCell({ record }: { record: InventoryRecord }) {
  const { freshness } = record;
  if (freshness.stale) {
    return (
      <div>
        <StatusPill tone="solid">Needs check</StatusPill>
        <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/45">
          {freshness.lastVerifiedAt
            ? `Checked ${formatDate(freshness.lastVerifiedAt)} · ${freshness.ageDays}d ago · stale`
            : "Never physically checked"}
        </p>
      </div>
    );
  }
  return (
    <div>
      <StatusPill tone="positive">Physically checked</StatusPill>
      <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/45">
        {formatDate(freshness.lastVerifiedAt)} · {freshness.ageDays}d ago
      </p>
    </div>
  );
}

export function InventoryBrowser({
  initialItems,
  initialTotal,
  holders,
  loadError,
  canEdit,
}: {
  initialItems: InventoryRecord[];
  initialTotal: number;
  holders: HolderSummary[];
  loadError: string | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [holderList, setHolderList] = useState(holders);
  const [query, setQuery] = useState("");
  const [holderId, setHolderId] = useState("all");
  const [condition, setCondition] = useState("all");
  const [needsCheck, setNeedsCheck] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(loadError);
  const [editing, setEditing] = useState<InventoryRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const didMountRef = useRef(false);

  const filtersActive = query.trim() !== "" || holderId !== "all" || condition !== "all" || needsCheck;

  const staleCount = useMemo(() => items.filter((r) => r.freshness.stale).length, [items]);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ pageSize: "100" });
    if (query.trim()) params.set("search", query.trim());
    if (holderId !== "all") params.set("holderId", holderId);
    if (condition !== "all") params.set("condition", condition);
    if (needsCheck) params.set("needsCheck", "true");
    setLoading(true);
    try {
      const res = await fetch(`/api/inventory?${params.toString()}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.data === null) {
        setFetchError(body?.error?.message ?? "The inventory list could not be loaded.");
        return;
      }
      setItems(body.data as InventoryRecord[]);
      setTotal(Number(body.meta?.total ?? body.data.length));
      setFetchError(null);
    } catch {
      setFetchError("The inventory API could not be reached. No data was changed.");
    } finally {
      setLoading(false);
    }
  }, [query, holderId, condition, needsCheck]);

  useEffect(() => {
    // SSR already supplied initialItems with default filters; avoid a duplicate mount fetch.
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  async function refreshHolders() {
    try {
      const res = await fetch("/api/holders", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.data) setHolderList(body.data as HolderSummary[]);
    } catch {
      /* the next page load will retry */
    }
  }

  function handleSaved() {
    setCreating(false);
    setEditing(null);
    setSavedNote("Saved to the database. The list below was reloaded from Supabase.");
    void load();
    void refreshHolders();
    router.refresh();
  }

  function clearFilters() {
    setQuery("");
    setHolderId("all");
    setCondition("all");
    setNeedsCheck(false);
  }

  const formOpen = canEdit && (creating || editing !== null);

  const panel = (
    <Panel
      title="Inventory records"
      meta="Live database · holder-reported vs physically checked"
      bodyClassName="p-0"
      action={
        <span className="flex items-center gap-3">
          <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
            {loading ? "Loading…" : `${items.length} shown · ${total} in database`}
          </span>
          {canEdit ? (
            <button
              type="button"
              onClick={() => {
                setCreating((v) => !v);
                setEditing(null);
              }}
              className={`${btn.solid} px-3 py-1.5`}
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              Add record
            </button>
          ) : null}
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
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search designation, maker, part number or holder code"
            aria-label="Search inventory"
            className="w-full border border-charcoal/20 bg-white py-2 pl-8 pr-2.5 text-[12px] text-charcoal placeholder:text-charcoal/35 focus:border-charcoal focus:outline-none"
          />
        </div>
        <select
          value={holderId}
          onChange={(e) => setHolderId(e.target.value)}
          aria-label="Filter by holder"
          className={selectClass}
        >
          <option value="all">All holders</option>
          {holderList.map((h) => (
            <option key={h.id} value={h.id}>
              {h.code} · {h.name}
              {h.active ? "" : " (inactive)"}
            </option>
          ))}
        </select>
        <select
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          aria-label="Filter by condition"
          className={selectClass}
        >
          <option value="all">All conditions</option>
          {(Object.keys(conditionLabel) as PartCondition[]).map((c) => (
            <option key={c} value={c}>
              {conditionLabel[c]}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setNeedsCheck((v) => !v)}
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

      {savedNote ? (
        <p role="status" className="border-b border-charcoal/10 bg-ivory/60 px-4 py-2 font-mono text-[9px] uppercase tracking-label text-charcoal/60">
          {savedNote}
        </p>
      ) : null}
      {fetchError ? (
        <p role="alert" className="border-b border-safety-ink/30 bg-safety/[0.06] px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
          {fetchError}
        </p>
      ) : null}

      {items.length === 0 && !loading ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title={total === 0 && !filtersActive ? "No inventory yet" : "No matching record"}
            copy={
              total === 0 && !filtersActive
                ? "Add the first stock record. It is stored in PostgreSQL and can be used by the matching API at once."
                : "Change the search term, holder or condition filter, or turn off the check filter."
            }
            action={
              filtersActive ? (
                <button type="button" onClick={clearFilters} className="font-mono text-[9px] uppercase tracking-label text-safety-ink underline underline-offset-4">
                  Clear filters
                </button>
              ) : canEdit ? (
                <button type="button" onClick={() => setCreating(true)} className={`${btn.solid} px-3 py-1.5`}>
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" /> Add record
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <caption className="sr-only">Live inventory with holder, dimensions, quantities and freshness.</caption>
              <thead>
                <tr className="border-b border-charcoal/20 bg-ivory/70">
                  {["Holder / designation", "Dimensions", "Reported", "Verified qty", "Reserved", "Available", "Freshness", "Edit"].map((h, i) => (
                    <th key={h} scope="col" className={`whitespace-nowrap px-4 py-2.5 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/50 ${i === 0 ? "pl-5" : ""} ${i === 6 ? "" : ""} ${i === 7 ? "pr-5 text-right" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {items.map((record) => (
                  <tr key={record.id} className={`transition-colors hover:bg-ivory/60 ${record.freshness.stale ? "bg-safety/[0.04]" : ""}`}>
                    <td className="px-4 py-3 pl-5 align-top">
                      <p className="font-mono text-[11px] uppercase tracking-label text-charcoal">{record.designation}</p>
                      <p className="mt-1 text-[10px] text-charcoal/45">
                        {record.holder.code} · {record.holder.name} · {record.manufacturer} · {conditionLabel[record.condition]}
                      </p>
                      {record.manufacturerPartNumber ? (
                        <p className="mt-0.5 font-mono text-[9px] uppercase tracking-label text-charcoal/35">MPN {record.manufacturerPartNumber}</p>
                      ) : null}
                      {!record.holder.active ? (
                        <p className="mt-0.5 font-mono text-[8px] uppercase tracking-label text-safety-ink">Holder inactive</p>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[10px] tabular-nums text-charcoal/70">
                      {dimensionLabel(record)}
                      {record.binLocation ? <span className="block text-charcoal/35">Bin {record.binLocation}</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] tabular-nums">{record.recordedQuantity}</td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] tabular-nums">
                      {record.physicallyVerifiedQuantity !== undefined &&
                      record.physicallyVerifiedQuantity !== null
                        ? record.physicallyVerifiedQuantity
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] tabular-nums text-charcoal/50">{record.reservedQuantity}</td>
                    <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] font-medium tabular-nums">{record.availableQuantity}</td>
                    <td className="whitespace-nowrap px-4 py-3 align-top"><FreshnessCell record={record} /></td>
                    <td className="px-4 py-3 pr-5 align-top text-right">
                      {canEdit ? (
                        <button
                          type="button"
                          disabled={!record.holder.active}
                          onClick={() => { setEditing(record); setCreating(false); }}
                          className="inline-flex items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-ivory disabled:cursor-not-allowed disabled:border-charcoal/15 disabled:text-charcoal/30"
                        >
                          <Pencil aria-hidden="true" className="h-3 w-3" /> Edit
                        </button>
                      ) : (
                        <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-charcoal/10 xl:hidden">
            {items.map((record) => (
              <li key={record.id} className={`px-4 py-3.5 ${record.freshness.stale ? "bg-safety/[0.04]" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] uppercase tracking-label">{record.designation}</p>
                    <p className="mt-1 text-[10px] text-charcoal/45">
                      {record.holder.code} · {record.manufacturer} · {dimensionLabel(record)}
                    </p>
                  </div>
                  {canEdit ? (
                    <button
                      type="button"
                      disabled={!record.holder.active}
                      onClick={() => { setEditing(record); setCreating(false); }}
                      className="inline-flex shrink-0 items-center gap-1.5 border border-charcoal/25 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label disabled:cursor-not-allowed disabled:border-charcoal/15 disabled:text-charcoal/30"
                    >
                      <Pencil aria-hidden="true" className="h-3 w-3" /> Edit
                    </button>
                  ) : null}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
                  <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">Reported <span className="text-charcoal">{record.recordedQuantity}</span></span>
                  <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">Verified <span className="text-charcoal">{record.physicallyVerifiedQuantity !== undefined && record.physicallyVerifiedQuantity !== null ? record.physicallyVerifiedQuantity : "—"}</span></span>
                  <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">Reserved <span className="text-charcoal">{record.reservedQuantity}</span></span>
                  <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">Available <span className="text-charcoal">{record.availableQuantity}</span></span>
                </div>
                <div className="mt-2"><FreshnessCell record={record} /></div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );

    if (!formOpen) return panel;

  return (
    <div className="space-y-3">
      <div className="border border-charcoal/15 bg-white">
        <InventoryRecordForm
          holders={holderList}
          record={editing ?? undefined}
          onSaved={handleSaved}
          onCancel={() => { setCreating(false); setEditing(null); }}
        />
      </div>
      {panel}
    </div>
  );}
