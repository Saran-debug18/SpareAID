"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, MessageSquarePlus } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { EmptyState } from "@/components/app/empty-state";
import { PageHead } from "@/components/app/page-head";
import { Panel } from "@/components/app/panel";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import {
  ChatPanel,
  type VerificationMessage,
} from "@/components/verification/chat-panel";
import { ResponseSourceBadge } from "@/components/verification/response-source-badge";

export type VerificationMessageItem = {
  id: string;
  verificationRequestId: string;
  senderUserId: string | null;
  senderLabel: string;
  senderRole: string;
  channel: "IN_APP" | "TELEGRAM" | "SYSTEM";
  direction: "OUTBOUND" | "INBOUND" | "INTERNAL";
  content: string;
  metadata: Record<string, unknown> | null;
  deliveryStatus: string | null;
  externalMessageId: string | null;
  externalUpdateId: string | null;
  createdAt: string;
};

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
  lastMessageAt?: string;
  lastMessageSenderRole?: string | null;
  unreadCount?: number;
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
  messages?: VerificationMessageItem[];
};

type FilterId =
  | "all"
  | "PENDING"
  | "CONFIRMED"
  | "PARTIALLY_AVAILABLE"
  | "UNAVAILABLE"
  | "NEEDS_CLARIFICATION"
  | "TIMED_OUT";

type ResponseOutcome =
  | "CONFIRMED"
  | "PARTIALLY_AVAILABLE"
  | "UNAVAILABLE"
  | "NEEDS_CLARIFICATION";

type ConditionChoice = "NEW" | "USED" | "REFURBISHED" | "DAMAGED" | "UNKNOWN";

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
  if (record.messages && record.messages.length > 0) {
    return record.messages.map((msg) => {
      const from: VerificationMessage["from"] =
        msg.senderRole === "SYSTEM"
          ? "system"
          : msg.senderRole === "HOLDER"
            ? "holder"
            : "request";

      const meta = msg.metadata ?? null;
      const fields: { label: string; value: string }[] = [];
      if (meta && typeof meta.outcome === "string") {
        fields.push({ label: "Outcome", value: statusLabel(meta.outcome) });
      }
      if (meta && typeof meta.confirmedDesignation === "string") {
        fields.push({ label: "Marking", value: meta.confirmedDesignation });
      }
      if (meta && typeof meta.confirmedQuantity === "number") {
        fields.push({ label: "Quantity", value: `${meta.confirmedQuantity} pcs` });
      }
      if (meta && typeof meta.confirmedCondition === "string") {
        fields.push({ label: "Condition", value: meta.confirmedCondition });
      }
      if (meta && typeof meta.requestReference === "string") {
        fields.push({ label: "Request", value: meta.requestReference });
      }
      if (meta && typeof meta.requestedQuantity === "number" && !meta.outcome) {
        fields.push({ label: "Requested qty", value: `${meta.requestedQuantity} pcs` });
      }

      const externalRef = msg.externalMessageId
        ? `TG msg #${msg.externalMessageId}`
        : msg.externalUpdateId
          ? `TG upd #${msg.externalUpdateId}`
          : null;

      return {
        id: msg.id,
        from,
        senderLabel: msg.senderLabel,
        senderRole: msg.senderRole,
        channel: msg.channel,
        deliveryStatus: msg.deliveryStatus,
        externalRef,
        at: shortTimestamp(msg.createdAt),
        text: msg.content,
        fields: fields.length > 0 ? fields : undefined,
      };
    });
  }

  const messages: VerificationMessage[] = [
    {
      from: "request",
      senderLabel: "SpareAid check",
      channel: "IN_APP",
      deliveryStatus: record.deliveryStatus,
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
      senderLabel: "Holder response",
      senderRole: "HOLDER",
      channel: record.response.source === "telegram" ? "TELEGRAM" : "IN_APP",
      deliveryStatus: "RECORDED",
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
      channel: "SYSTEM",
      deliveryStatus: "EXPIRED",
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
  noteBanner,
}: {
  records: VerificationQueueItem[];
  userRole: string;
  loadError: string | null;
  noteBanner?: ReactNode;
}) {
  const router = useRouter();
  const [items, setItems] = useState<VerificationQueueItem[]>(records);
  const [filter, setFilter] = useState<FilterId>("all");
  const [selectedId, setSelectedId] = useState(records[0]?.id ?? "");
  const detailRef = useRef<HTMLDivElement>(null);

  // Holder in-app physical response form state
  const [outcome, setOutcome] = useState<ResponseOutcome>("CONFIRMED");
  const [designation, setDesignation] = useState("");
  const [quantity, setQuantity] = useState("");
  const [condition, setCondition] = useState<ConditionChoice>("NEW");
  const [note, setNote] = useState("");
  const [submittingResponse, setSubmittingResponse] = useState(false);
  const [responseError, setResponseError] = useState<string | null>(null);
  const [responseNotice, setResponseNotice] = useState<string | null>(null);

  // Shared timeline note composer state
  const [messageText, setMessageText] = useState("");
  const [postingMessage, setPostingMessage] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [messageNotice, setMessageNotice] = useState<string | null>(null);

  useEffect(() => {
    setItems(records);
  }, [records]);

  const counts = useMemo(() => {
    const map: Record<FilterId, number> = {
      all: items.length,
      PENDING: 0,
      CONFIRMED: 0,
      PARTIALLY_AVAILABLE: 0,
      UNAVAILABLE: 0,
      NEEDS_CLARIFICATION: 0,
      TIMED_OUT: 0,
    };
    for (const record of items) {
      if (record.status in map) {
        map[record.status as Exclude<FilterId, "all">] += 1;
      }
    }
    return map;
  }, [items]);

  const queue = useMemo(
    () =>
      filter === "all"
        ? items
        : items.filter((record) => record.status === filter),
    [items, filter],
  );

  const selected =
    queue.find((record) => record.id === selectedId) ?? queue[0] ?? null;

  // Reset response defaults cleanly when selection changes
  useEffect(() => {
    if (!selected) return;
    setOutcome("CONFIRMED");
    setDesignation(selected.inventoryItem?.designation ?? selected.request.designation);
    setQuantity(
      String(
        selected.inventoryItem
          ? Math.max(
              selected.inventoryItem.reservedQuantity,
              Math.min(selected.requestedQuantity, selected.inventoryItem.recordedQuantity),
            )
          : selected.requestedQuantity,
      ),
    );
    setCondition(
      (selected.inventoryItem?.condition as ConditionChoice | undefined) ?? "NEW",
    );
    setNote("");
    setResponseError(null);
    setResponseNotice(null);
    setMessageError(null);
    setMessageNotice(null);
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function markAsRead(id: string) {
    const target = items.find((row) => row.id === id);
    if (!target || (target.unreadCount ?? 0) === 0) return;
    setItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, unreadCount: 0 } : row)),
    );
    void fetch(`/api/verifications/${encodeURIComponent(id)}/read`, {
      method: "POST",
    }).catch(() => {});
  }

  function selectRecord(id: string) {
    setSelectedId(id);
    markAsRead(id);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      window.setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }
  }

  async function submitHolderResponse(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setSubmittingResponse(true);
    setResponseError(null);
    setResponseNotice(null);

    const needsDetails =
      outcome === "CONFIRMED" || outcome === "PARTIALLY_AVAILABLE";

    let parsedQty: number | undefined;
    if (needsDetails) {
      if (!/^\d+$/.test(quantity.trim())) {
        setResponseError("Enter a whole number of physically inspected pieces.");
        setSubmittingResponse(false);
        return;
      }
      parsedQty = Number(quantity.trim());
    }

    try {
      const response = await fetch(
        `/api/verifications/${encodeURIComponent(selected.id)}/respond`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            outcome,
            ...(needsDetails
              ? {
                  confirmedDesignation: designation.trim(),
                  confirmedQuantity: parsedQty,
                  confirmedCondition: condition,
                }
              : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setResponseError(
          body?.error?.message ?? "Verification response could not be recorded.",
        );
        return;
      }
      const updated = body.data as VerificationQueueItem;
      setItems((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      setResponseNotice(
        `Recorded ${statusLabel(updated.status)} response in PostgreSQL (${updated.reference}).`,
      );
      router.refresh();
    } catch {
      setResponseError("Could not reach the verification API. No stock was changed.");
    } finally {
      setSubmittingResponse(false);
    }
  }

  async function submitMessage(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) return;
    const trimmed = messageText.trim();
    if (!trimmed) {
      setMessageError("Enter a verification note before sending.");
      return;
    }

    setPostingMessage(true);
    setMessageError(null);
    setMessageNotice(null);
    try {
      const response = await fetch(
        `/api/verifications/${encodeURIComponent(selected.id)}/messages`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ content: trimmed }),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setMessageError(body?.error?.message ?? "Message could not be recorded.");
        return;
      }
      const createdMsg = body.data as VerificationMessageItem;
      setItems((prev) =>
        prev.map((row) =>
          row.id === selected.id
            ? {
                ...row,
                unreadCount: 0,
                lastMessageAt: createdMsg.createdAt,
                messages: [...(row.messages ?? []), createdMsg],
              }
            : row,
        ),
      );
      setMessageText("");
      setMessageNotice(
        createdMsg.deliveryStatus === "DELIVERED"
          ? "Message recorded in SpareAid and delivered to holder's Telegram."
          : createdMsg.deliveryStatus === "FAILED"
            ? "Message saved in SpareAid timeline (Telegram delivery failed and queued for retry)."
            : "Message recorded in the verification timeline.",
      );
    } catch {
      setMessageError("Could not reach the verification API.");
    } finally {
      setPostingMessage(false);
    }
  }

  const pendingCount = counts.PENDING;
  const confirmedCount = counts.CONFIRMED + counts.PARTIALLY_AVAILABLE;
  const attentionCount =
    counts.NEEDS_CLARIFICATION + counts.UNAVAILABLE + counts.TIMED_OUT;

  const canAnswerInApp =
    userRole === "HOLDER" &&
    selected !== null &&
    selected.status === "PENDING" &&
    !selected.expired;

  const canPostNote =
    selected !== null &&
    (userRole === "HOLDER" ||
      userRole === "ENGINEER" ||
      userRole === "ADMIN" ||
      userRole === "COORDINATOR");

  const needsDetails =
    outcome === "CONFIRMED" || outcome === "PARTIALLY_AVAILABLE";

  return (
    <>
      <PageHead
        eyebrow={`Physical checks / Live PostgreSQL / ${userRole}`}
        title="VERIFICATION QUEUE"
        description="Physical stock verification requests and recorded holder responses from PostgreSQL. Overdue pending requests time out automatically."
        actions={
          userRole === "HOLDER" ? (
            <Link href="/inventory" className={btn.outline}>
              Open inventory
            </Link>
          ) : (
            <Link href="/requests" className={btn.outline}>
              My requests
            </Link>
          )
        }
        meta={[
          { label: "Total checks", value: loadError ? "—" : String(items.length).padStart(2, "0") },
          { label: "Pending", value: loadError ? "—" : String(pendingCount).padStart(2, "0") },
          { label: "Confirmed", value: loadError ? "—" : String(confirmedCount).padStart(2, "0") },
          { label: "Timed out / issue", value: loadError ? "—" : String(attentionCount).padStart(2, "0") },
        ]}
      />
      {noteBanner}

      {loadError ? (
        <EmptyState title="Verification queue unavailable" copy={loadError} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No verification checks yet"
          copy={
            userRole === "HOLDER"
              ? "No physical verification requests have been sent to your holder yet. When an engineer requests a physical stock check, you can inspect and answer it directly here."
              : "No physical verification requests have been created for your requests yet. Create one from a request's matching results or reserve eligible holder-reported stock."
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
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Panel
              title="Verification queue"
              meta={`${String(items.length).padStart(2, "0")} records · live PostgreSQL`}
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
                            {(record.unreadCount ?? 0) > 0 ? (
                              <span className="border border-safety/60 bg-safety/20 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal">
                                {record.unreadCount} unread
                              </span>
                            ) : null}
                            <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                              {record.responseSource ? record.responseSource : record.deliveryStatus}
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
                      ["Answered at", shortTimestamp(selected.respondedAt)],
                      [
                        "Telegram notice",
                        `${selected.deliveryStatus} (${selected.deliveryAttempts})`,
                      ],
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

                {canAnswerInApp ? (
                  <form
                    onSubmit={submitHolderResponse}
                    className="border-t border-charcoal/15 bg-ivory/70 px-4 py-4 sm:px-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono text-[9px] uppercase tracking-label text-charcoal">
                        Submit physical shelf verification (In-app)
                      </p>
                      <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                        Reserved qty untouched ({selected.inventoryItem?.reservedQuantity ?? 0} pcs)
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {(
                        [
                          ["CONFIRMED", "Confirm available"],
                          ["PARTIALLY_AVAILABLE", "Partial qty"],
                          ["UNAVAILABLE", "Unavailable"],
                          ["NEEDS_CLARIFICATION", "Need clarification"],
                        ] as const
                      ).map(([id, text]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setOutcome(id)}
                          aria-pressed={outcome === id}
                          className={`border px-2.5 py-2 font-mono text-[8px] uppercase tracking-label transition-colors ${
                            outcome === id
                              ? "border-charcoal bg-charcoal text-ivory"
                              : "border-charcoal/20 bg-white text-charcoal/70 hover:border-charcoal"
                          }`}
                        >
                          {text}
                        </button>
                      ))}
                    </div>

                    {needsDetails ? (
                      <div className="mt-3 grid gap-3 sm:grid-cols-3">
                        <label className="block">
                          <span className="block font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                            Actual part designation
                          </span>
                          <input
                            type="text"
                            name="confirmedDesignation"
                            required
                            maxLength={120}
                            value={designation}
                            onChange={(e) => setDesignation(e.target.value)}
                            className="mt-1 w-full border border-charcoal/25 bg-white px-2.5 py-2 font-mono text-[11px] uppercase text-charcoal focus:border-charcoal focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="block font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                            Physical qty (pcs)
                          </span>
                          <input
                            type="number"
                            name="confirmedQuantity"
                            required
                            min={1}
                            max={100000}
                            step={1}
                            value={quantity}
                            onChange={(e) => setQuantity(e.target.value)}
                            className="mt-1 w-full border border-charcoal/25 bg-white px-2.5 py-2 font-mono text-[11px] tabular-nums text-charcoal focus:border-charcoal focus:outline-none"
                          />
                        </label>
                        <label className="block">
                          <span className="block font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                            Condition
                          </span>
                          <select
                            name="confirmedCondition"
                            value={condition}
                            onChange={(e) =>
                              setCondition(e.target.value as ConditionChoice)
                            }
                            className="mt-1 w-full border border-charcoal/25 bg-white px-2.5 py-2 font-mono text-[11px] uppercase text-charcoal focus:border-charcoal focus:outline-none"
                          >
                            <option value="NEW">NEW</option>
                            <option value="USED">USED</option>
                            <option value="REFURBISHED">REFURBISHED</option>
                            <option value="DAMAGED">DAMAGED</option>
                            <option value="UNKNOWN">UNKNOWN</option>
                          </select>
                        </label>
                      </div>
                    ) : null}

                    <label className="mt-3 block">
                      <span className="block font-mono text-[8px] uppercase tracking-label text-charcoal/55">
                        Optional inspection note
                      </span>
                      <textarea
                        name="note"
                        rows={2}
                        maxLength={500}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Shelf bin location, seal inspection or clarification note..."
                        className="mt-1 w-full border border-charcoal/25 bg-white px-2.5 py-2 text-[12px] text-charcoal placeholder:text-charcoal/35 focus:border-charcoal focus:outline-none"
                      />
                    </label>

                    {responseError ? (
                      <p
                        role="alert"
                        className="mt-2 font-mono text-[9px] uppercase tracking-label text-safety-ink"
                      >
                        {responseError}
                      </p>
                    ) : null}

                    {responseNotice ? (
                      <p
                        role="status"
                        className="mt-2 font-mono text-[9px] uppercase tracking-label text-charcoal"
                      >
                        {responseNotice}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
                        Updates physically verified quantity atomically; never reserves stock.
                      </span>
                      <button
                        type="submit"
                        disabled={submittingResponse}
                        className={`${btn.dark} px-4 py-2 text-[9px] disabled:opacity-40`}
                      >
                        <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                        {submittingResponse ? "Saving check…" : "Record verification"}
                      </button>
                    </div>
                  </form>
                ) : null}

                <div className="border-t border-charcoal/10 px-4 py-4 sm:px-5">
                  <ChatPanel
                    title={`Check timeline / ${selected.request.reference}`}
                    messages={buildMessages(selected)}
                    deliveryLabel={`Delivery: ${selected.deliveryStatus}`}
                  />

                  {canPostNote ? (
                    <form onSubmit={submitMessage} className="mt-3 border border-charcoal/15 bg-white p-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <label className="min-w-0 flex-1">
                          <span className="block font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                            Add note to this check timeline (never changes stock quantities)
                          </span>
                          <input
                            type="text"
                            name="timelineNote"
                            maxLength={1000}
                            value={messageText}
                            onChange={(e) => setMessageText(e.target.value)}
                            placeholder="Write a clarification or follow-up note tied to this verification..."
                            className="mt-1 w-full border border-charcoal/20 bg-ivory px-2.5 py-2 text-[12px] text-charcoal placeholder:text-charcoal/35 focus:border-charcoal focus:outline-none"
                          />
                        </label>
                        <button
                          type="submit"
                          disabled={postingMessage}
                          className={`${btn.outline} shrink-0 px-3 py-2 text-[9px] disabled:opacity-40`}
                        >
                          <MessageSquarePlus aria-hidden="true" className="h-3 w-3" />
                          {postingMessage ? "Sending…" : "Post note"}
                        </button>
                      </div>
                      {messageError ? (
                        <p role="alert" className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-safety-ink">
                          {messageError}
                        </p>
                      ) : null}
                      {messageNotice ? (
                        <p role="status" className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/60">
                          {messageNotice}
                        </p>
                      ) : null}
                    </form>
                  ) : null}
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
      )}
    </>
  );
}
