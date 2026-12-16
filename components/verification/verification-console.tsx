"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { Panel } from "@/components/app/panel";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import {
  ChatPanel,
  type VerificationMessage,
} from "@/components/verification/chat-panel";
import { ResponseSourceBadge } from "@/components/verification/response-source-badge";

export type VerificationQueueItem = {
  id: string;
  reference: string;
  status: string;
  requestedQuantity: number;
  confirmedDesignation: string | null;
  confirmedQuantity: number | null;
  confirmedCondition: string | null;
  responseNote: string | null;
  responseSource: string | null;
  requestedAt: string;
  respondedAt: string | null;
  expiresAt: string;
  expired: boolean;
  deliveryStatus: string;
  deliveryAttempts: number;
  deliverySentAt: string | null;
  holder?: { id: string; code: string; name: string };
  request: {
    id: string;
    reference: string;
    designation: string;
    manufacturer: string | null;
    quantity: number;
  };
  inventoryItem: {
    id: string;
    designation: string;
    manufacturer: string;
    condition: string;
    recordedQuantity: number;
    confirmedQuantity: number;
    reservedQuantity: number;
  } | null;
  response: {
    id: string;
    outcome: string;
    confirmedDesignation: string | null;
    confirmedQuantity: number | null;
    confirmedCondition: string | null;
    note: string | null;
    source: string;
    respondedAt: string;
  } | null;
};

type FilterId =
  | "all"
  | "PENDING"
  | "CONFIRMED"
  | "PARTIALLY_AVAILABLE"
  | "UNAVAILABLE"
  | "NEEDS_CLARIFICATION"
  | "TIMED_OUT";

const filterOrder: FilterId[] = [
  "all",
  "PENDING",
  "CONFIRMED",
  "PARTIALLY_AVAILABLE",
  "UNAVAILABLE",
  "NEEDS_CLARIFICATION",
  "TIMED_OUT",
];

function statusLabel(status: string): string {
  switch (status) {
    case "PENDING":
      return "Pending";
    case "CONFIRMED":
      return "Confirmed";
    case "PARTIALLY_AVAILABLE":
      return "Partial";
    case "UNAVAILABLE":
      return "Unavailable";
    case "NEEDS_CLARIFICATION":
      return "Needs clarification";
    case "REJECTED":
      return "Rejected";
    case "TIMED_OUT":
      return "Timed out";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status;
  }
}

function statusTone(status: string): PillTone {
  switch (status) {
    case "CONFIRMED":
    case "PARTIALLY_AVAILABLE":
      return "positive";
    case "PENDING":
      return "pending";
    case "REJECTED":
    case "UNAVAILABLE":
      return "negative";
    case "NEEDS_CLARIFICATION":
      return "neutral";
    default:
      return "muted";
  }
}

function shortTimestamp(iso: string | null): string {
  if (!iso) return "—";
  return `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")}Z`;
}

function buildMessages(record: VerificationQueueItem): VerificationMessage[] {
  const messages: VerificationMessage[] = [
    {
      from: "request",
      at: shortTimestamp(record.requestedAt),
      text: "Physical stock check created for inventory matching.",
      fields: [
        { label: "Request", value: record.request.reference },
        { label: "Designation", value: record.request.designation },
        { label: "Requested qty", value: `${record.requestedQuantity} pcs` },
        {
          label: "Delivery state",
          value: `${record.deliveryStatus} (${record.deliveryAttempts} attempt${
            record.deliveryAttempts === 1 ? "" : "s"
          })`,
        },
      ],
    },
  ];

  if (record.response) {
    messages.push({
      from: "holder",
      at: shortTimestamp(record.response.respondedAt),
      text: record.response.note ?? `Holder answered: ${statusLabel(record.response.outcome)}.`,
      fields: [
        { label: "Outcome", value: statusLabel(record.response.outcome) },
        ...(record.response.confirmedDesignation
          ? [{ label: "Marking", value: record.response.confirmedDesignation }]
          : []),
        ...(record.response.confirmedQuantity !== null
          ? [{ label: "Quantity", value: `${record.response.confirmedQuantity} pcs` }]
          : []),
        ...(record.response.confirmedCondition
          ? [{ label: "Condition", value: record.response.confirmedCondition }]
          : []),
      ],
    });
  } else if (record.status === "TIMED_OUT") {
    messages.push({
      from: "system",
      at: shortTimestamp(record.expiresAt),
      text: "Verification window expired without a holder answer.",
    });
  }

  return messages;
}

export function VerificationConsole({
  records,
  userRole,
  loadError,
}: {
  records: VerificationQueueItem[];
  userRole: string;
  loadError: string | null;
}) {
  const [filter, setFilter] = useState<FilterId>("all");
  const [selectedId, setSelectedId] = useState(records[0]?.id ?? "");
  const detailRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    const map: Record<FilterId, number> = {
      all: records.length,
      PENDING: 0,
      CONFIRMED: 0,
      PARTIALLY_AVAILABLE: 0,
      UNAVAILABLE: 0,
      NEEDS_CLARIFICATION: 0,
      TIMED_OUT: 0,
    };
    for (const record of records) {
      if (record.status in map) {
        map[record.status as Exclude<FilterId, "all">] += 1;
      }
    }
    return map;
  }, [records]);

  const queue = useMemo(
    () =>
      filter === "all"
        ? records
        : records.filter((record) => record.status === filter),
    [records, filter],
  );

  const selected =
    queue.find((record) => record.id === selectedId) ?? queue[0] ?? null;

  function selectRecord(id: string) {
    setSelectedId(id);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      window.setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }
  }

  if (loadError) {
    return (
      <EmptyState
        title="Verification queue unavailable"
        copy={loadError}
      />
    );
  }

  if (records.length === 0) {
    return (
      <EmptyState
        title="No verification checks yet"
        copy={
          userRole === "HOLDER"
            ? "No physical verification requests have been sent to your holder yet. Live Telegram bot connectivity is not enabled in this environment."
            : "No physical verification requests have been created for your requests yet. Ranked matches can still be reserved directly as holder-reported stock."
        }
        action={
          userRole !== "HOLDER" ? (
            <Link
              href="/requests"
              className="font-mono text-[9px] uppercase tracking-label text-safety-ink underline underline-offset-4"
            >
              Open my requests
            </Link>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="lg:col-span-5">
        <Panel
          title="Verification queue"
          meta={`${String(records.length).padStart(2, "0")} records · live PostgreSQL`}
          bodyClassName="p-0"
        >
          <div className="flex flex-wrap gap-1.5 border-b border-charcoal/10 px-3 py-2.5">
            {filterOrder.map((id) => {
              const active = filter === id;
              const label = id === "all" ? "All" : statusLabel(id);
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
              No verification record in this state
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
                          {record.reference} · {record.request.reference}
                        </span>
                        <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {shortTimestamp(record.respondedAt ?? record.requestedAt)}
                        </span>
                      </div>
                      <p className="mt-1 font-display text-lg uppercase leading-none tracking-wide">
                        {record.request.designation}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-charcoal/50">
                        {record.holder ? `${record.holder.code} · ` : ""}
                        needs {record.requestedQuantity} pcs
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <StatusPill tone={statusTone(record.status)}>
                          {statusLabel(record.status)}
                        </StatusPill>
                        <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {record.deliveryStatus}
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
            title={`Record ${selected.reference}`}
            meta={`${selected.request.reference} · ${selected.request.designation}`}
            bodyClassName="p-0"
            action={<ResponseSourceBadge source={selected.responseSource} />}
          >
            <div className="px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-display text-3xl uppercase leading-none tracking-wide">
                    {selected.request.designation}
                  </p>
                  <p className="mt-2 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                    {selected.holder
                      ? `${selected.holder.code} · ${selected.holder.name}`
                      : "Your holder stock"}
                    {" · "}
                    Expires {shortTimestamp(selected.expiresAt)}
                  </p>
                </div>
                <StatusPill tone={statusTone(selected.status)}>
                  {statusLabel(selected.status)}
                </StatusPill>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-px border border-charcoal/15 bg-charcoal/15 sm:grid-cols-3">
                {[
                  ["Requested qty", `${selected.requestedQuantity} pcs`],
                  ["Confirmed marking", selected.confirmedDesignation ?? "—"],
                  [
                    "Confirmed qty",
                    selected.confirmedQuantity === null
                      ? "—"
                      : `${selected.confirmedQuantity} pcs`,
                  ],
                  ["Condition", selected.confirmedCondition ?? "Not stated"],
                  [
                    "Answered at",
                    shortTimestamp(selected.respondedAt),
                  ],
                  ["Delivery", `${selected.deliveryStatus} (${selected.deliveryAttempts})`],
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

              {selected.status === "REJECTED" && selected.confirmedDesignation ? (
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border border-charcoal bg-charcoal px-3 py-2.5 text-ivory">
                  <span className="font-mono text-[9px] uppercase tracking-label text-steel">
                    Requested {selected.request.designation}
                  </span>
                  <ArrowRight aria-hidden="true" className="h-3 w-3 text-safety" />
                  <span className="font-mono text-[9px] uppercase tracking-label">
                    Confirmed {selected.confirmedDesignation}
                  </span>
                </div>
              ) : null}

              {selected.responseNote ? (
                <p className="mt-3 border-l-2 border-charcoal/15 pl-2.5 text-[11px] leading-relaxed text-charcoal/55">
                  {selected.responseNote}
                </p>
              ) : null}
            </div>

            <div className="border-t border-charcoal/10 px-4 py-4 sm:px-5">
              <ChatPanel
                title={`Check timeline / ${selected.request.reference}`}
                messages={buildMessages(selected)}
                deliveryLabel={`Delivery: ${selected.deliveryStatus}`}
              />
            </div>

            {userRole !== "HOLDER" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/15 bg-ivory/40 px-4 py-3 sm:px-5">
                <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                  Matches and reservations are managed on the request page
                </span>
                <Link
                  href={`/requests/${encodeURIComponent(selected.request.id)}/matches`}
                  className="font-mono text-[9px] uppercase tracking-label text-charcoal underline decoration-charcoal/25 underline-offset-4 hover:text-safety-ink"
                >
                  Open {selected.request.reference} matches →
                </Link>
              </div>
            ) : null}
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
