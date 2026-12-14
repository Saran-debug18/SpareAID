"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowRight, MessageSquarePlus, ShieldCheck } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { Panel } from "@/components/app/panel";
import { StatusPill } from "@/components/app/status-pill";
import { ChatPanel } from "@/components/verification/chat-panel";
import { ResponseSourceBadge } from "@/components/verification/response-source-badge";
import {
  verificationStateLabel,
  verificationStateTone,
  type VerificationMessage,
  type VerificationRecord,
  type VerificationState,
} from "@/lib/spareaid-data";

type FilterId = "all" | VerificationState;

const filterOrder: FilterId[] = [
  "all",
  "pending",
  "confirmed",
  "unavailable",
  "needs-clarification",
  "rejected",
  "timed-out",
];

export function VerificationConsole({ records }: { records: VerificationRecord[] }) {
  const [filter, setFilter] = useState<FilterId>("all");
  const [selectedId, setSelectedId] = useState(records[0]?.id ?? "");
  const [extraMessages, setExtraMessages] = useState<VerificationMessage[]>([]);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    const map = { all: records.length } as Record<FilterId, number>;
    for (const record of records) {
      map[record.state as FilterId] = (map[record.state as FilterId] ?? 0) + 1;
    }
    return map;
  }, [records]);

  const queue = useMemo(
    () => (filter === "all" ? records : records.filter((record) => record.state === filter)),
    [records, filter],
  );

  const selected =
    records.find((record) => record.id === selectedId) ?? records[0] ?? null;

  function selectRecord(id: string) {
    setSelectedId(id);
    setExtraMessages([]);
    setActionNote(null);

    if (window.matchMedia("(max-width: 1023px)").matches) {
      window.setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }
  }

  function addDemoAction(kind: "clarify" | "accept") {
    if (!selected) return;
    const message: VerificationMessage =
      kind === "clarify"
        ? {
            from: "engineer",
            at: "demo",
            text: "Clarification requested: read the full marking again and state the exact suffix and condition.",
          }
        : {
            from: "system",
            at: "demo",
            text: `Confirmation accepted by Demo Engineer for ${selected.requestId}. This is a local demo action.`,
          };

    setExtraMessages((current) => [...current, message]);
    setActionNote(
      kind === "clarify"
        ? "Clarification note added locally. Nothing was sent to a holder."
        : "Record marked as accepted in this browser session only. Nothing was saved.",
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="lg:col-span-5">
        <Panel
          title="Verification queue"
          meta="06 records · one holder answer each"
          bodyClassName="p-0"
        >
          <div className="flex flex-wrap gap-1.5 border-b border-charcoal/10 px-3 py-2.5">
            {filterOrder.map((id) => {
              const active = filter === id;
              const label = id === "all" ? "All" : verificationStateLabel[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  aria-pressed={active}
                  className={`border px-2 py-1.5 font-mono text-[8px] uppercase tracking-label transition-colors ${
                    active
                      ? "border-charcoal bg-charcoal text-ivory"
                      : "border-charcoal/20 bg-white text-charcoal/55 hover:border-charcoal/50 hover:text-charcoal"
                  }`}
                >
                  {label}
                  <span className={active ? "ml-1 text-safety" : "ml-1 text-charcoal/35"}>
                    {String(counts[id] ?? 0).padStart(2, "0")}
                  </span>
                </button>
              );
            })}
          </div>

          {queue.length === 0 ? (
            <p className="px-4 py-8 text-center font-mono text-[9px] uppercase tracking-label text-charcoal/45">
              No record in this state
            </p>
          ) : (
            <ul className="divide-y divide-charcoal/10">
              {queue.map((record) => {
                const active = record.id === selected?.id;
                return (
                  <li key={record.id}>
                    <button
                      type="button"
                      onClick={() => selectRecord(record.id)}
                      aria-pressed={active}
                      className={`w-full border-l-2 px-4 py-3 text-left transition-colors ${
                        active
                          ? "border-safety bg-ivory"
                          : "border-transparent hover:bg-ivory/60"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                          {record.id} · {record.requestId}
                        </span>
                        <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {record.timestamp}
                        </span>
                      </div>
                      <p className="mt-1 font-display text-lg uppercase leading-none tracking-wide">
                        {record.designation}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-charcoal/50">
                        {record.holder} · {record.distanceKm} km · needs{" "}
                        {record.requestedQty} pcs
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <StatusPill tone={verificationStateTone[record.state]}>
                          {verificationStateLabel[record.state]}
                        </StatusPill>
                        <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {record.source === "demo" ? "Simulated" : "Telegram"}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <div ref={detailRef} className="scroll-mt-20 lg:col-span-7">
        {selected ? (
          <Panel
            title={`Record ${selected.id}`}
            meta={`${selected.requestId} · ${selected.designation}`}
            bodyClassName="p-0"
            action={<ResponseSourceBadge source={selected.source} />}
          >
            <div className="px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-display text-3xl uppercase leading-none tracking-wide">
                    {selected.designation}
                  </p>
                  <p className="mt-2 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                    {selected.holder} · {selected.distanceKm} km away
                  </p>
                </div>
                <StatusPill tone={verificationStateTone[selected.state]}>
                  {verificationStateLabel[selected.state]}
                </StatusPill>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-px border border-charcoal/15 bg-charcoal/15 sm:grid-cols-3">
                {[
                  ["Requested qty", `${selected.requestedQty} pcs`],
                  ["Confirmed designation", selected.confirmedDesignation ?? "—"],
                  [
                    "Confirmed qty",
                    selected.confirmedQty === null ? "—" : `${selected.confirmedQty} pcs`,
                  ],
                  ["Condition", selected.condition ?? "Not stated"],
                  ["Timestamp", selected.timestamp],
                  ["Response source", selected.source === "demo" ? "Simulated" : "Telegram"],
                ].map(([label, value]) => (
                  <div key={label} className="bg-white px-3 py-2.5">
                    <dt className="font-mono text-[8px] uppercase leading-tight tracking-label text-charcoal/40">
                      {label}
                    </dt>
                    <dd className="mt-1.5 break-words font-mono text-[10px] uppercase leading-tight tracking-label text-charcoal">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              {selected.state === "rejected" ? (
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border border-charcoal bg-charcoal px-3 py-2.5 text-ivory">
                  <span className="font-mono text-[9px] uppercase tracking-label text-steel">
                    Requested {selected.designation}
                  </span>
                  <ArrowRight aria-hidden="true" className="h-3 w-3 text-safety" />
                  <span className="font-mono text-[9px] uppercase tracking-label">
                    Confirmed {selected.confirmedDesignation}
                  </span>
                  <span className="ml-auto font-mono text-[8px] uppercase tracking-label text-safety">
                    Designation mismatch
                  </span>
                </div>
              ) : null}

              {selected.state === "needs-clarification" ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-safety-ink/40 bg-safety/[0.05] px-3 py-2.5">
                  <p className="font-mono text-[9px] uppercase tracking-label text-safety-ink">
                    Suffix or condition not confirmed
                  </p>
                  <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                    Ask for a second reading
                  </p>
                </div>
              ) : null}

              <p className="mt-3 border-l-2 border-charcoal/15 pl-2.5 text-[11px] leading-relaxed text-charcoal/55">
                {selected.note}
              </p>
            </div>

            <div className="border-t border-charcoal/10 px-4 py-4 sm:px-5">
              <ChatPanel
                title={`Check transcript / ${selected.requestId}`}
                messages={[...selected.messages, ...extraMessages]}
              />
            </div>

            <div className="border-t border-charcoal/15 bg-ivory/40 px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => addDemoAction("clarify")}
                  className={`${btn.outline} px-3 py-2 text-[9px]`}
                >
                  <MessageSquarePlus aria-hidden="true" className="h-3 w-3" />
                  Request clarification
                </button>
                <button
                  type="button"
                  onClick={() => addDemoAction("accept")}
                  className={`${btn.dark} px-3 py-2 text-[9px]`}
                >
                  <ShieldCheck aria-hidden="true" className="h-3 w-3" />
                  Accept confirmation
                </button>
                <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                  Local demo actions only
                </span>
              </div>
              {actionNote ? (
                <p
                  role="status"
                  className="mt-2.5 border border-charcoal/15 bg-white px-2.5 py-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/55"
                >
                  {actionNote}
                </p>
              ) : null}
            </div>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
