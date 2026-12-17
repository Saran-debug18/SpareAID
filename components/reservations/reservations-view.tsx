"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clock3, RefreshCw, Search, TriangleAlert, X } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { EmptyState } from "@/components/app/empty-state";
import { PageHead } from "@/components/app/page-head";
import { Panel } from "@/components/app/panel";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import {
  formatCountdown,
  reservationStatusLabel,
  shortTimestamp,
  type ReservationRecord,
  type ReservationStatus,
} from "@/components/reservations/types";

type FilterId = "all" | "ACTIVE" | "COMPLETED" | "EXPIRED" | "CANCELLED";

const filterOrder: FilterId[] = [
  "all",
  "ACTIVE",
  "COMPLETED",
  "EXPIRED",
  "CANCELLED",
];

const statusTone: Record<ReservationStatus, PillTone> = {
  ACTIVE: "solid",
  COMPLETED: "positive",
  EXPIRED: "negative",
  CANCELLED: "muted",
  RELEASED: "muted",
};

const statusOrder: Record<ReservationStatus, number> = {
  ACTIVE: 0,
  COMPLETED: 1,
  EXPIRED: 2,
  CANCELLED: 3,
  RELEASED: 4,
};

function formatSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  if (clamped <= 0) return "00:00";
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${String(hrs).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

function verificationBadgeLabel(reservation: ReservationRecord): string {
  if (reservation.physicallyVerifiedAtReservation) {
    return "Physically verified";
  }
  return "Holder-reported stock";
}

export function ReservationsView({
  initialReservations,
  userRole,
  loadError,
  noteBanner,
}: {
  initialReservations: ReservationRecord[];
  userRole: string;
  loadError: string | null;
  noteBanner?: ReactNode;
}) {
  const router = useRouter();
  const [items, setItems] = useState<ReservationRecord[]>(initialReservations);
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(loadError);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const expiredSyncRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setItems(initialReservations);
  }, [initialReservations]);

  const canCancel = userRole === "ENGINEER" || userRole === "ADMIN";
  const canComplete =
    userRole === "HOLDER" || userRole === "ADMIN" || userRole === "COORDINATOR";
  const isHolder = userRole === "HOLDER";

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/reservations?page=1&pageSize=100", {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setFetchError(
          body?.error?.message ?? "The reservation register could not be loaded.",
        );
        return;
      }
      setItems(body.data as ReservationRecord[]);
      setNowMs(Date.now());
      setFetchError(null);
      router.refresh();
    } catch {
      setFetchError("The reservation API could not be reached.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  const hasActive = useMemo(
    () => items.some((item) => item.status === "ACTIVE"),
    [items],
  );

  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      const justExpired = items.some(
        (item) =>
          item.status === "ACTIVE" &&
          new Date(item.expiresAt).getTime() <= currentNow &&
          !expiredSyncRef.current.has(item.id),
      );
      if (justExpired) {
        for (const item of items) {
          if (
            item.status === "ACTIVE" &&
            new Date(item.expiresAt).getTime() <= currentNow
          ) {
            expiredSyncRef.current.add(item.id);
          }
        }
        void refresh();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [hasActive, items, refresh]);

  const counts = useMemo(() => {
    const map: Record<FilterId, number> = {
      all: items.length,
      ACTIVE: 0,
      COMPLETED: 0,
      EXPIRED: 0,
      CANCELLED: 0,
    };
    for (const item of items) {
      if (item.status in map) {
        map[item.status as Exclude<FilterId, "all">] += 1;
      }
    }
    return map;
  }, [items]);

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (filter !== "all" && item.status !== filter) return false;
      if (!term) return true;
      return [
        item.reference,
        item.request.reference,
        item.inventoryItem.designation,
        item.holder.code,
        item.holder.name,
        item.engineer.name,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
    return [...filtered].sort((a, b) => {
      if (a.status !== b.status) return statusOrder[a.status] - statusOrder[b.status];
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [items, filter, query]);

  async function runAction(id: string, action: "cancel" | "complete") {
    setWorkingId(id);
    setFetchError(null);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/reservations/${encodeURIComponent(id)}/${action}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setFetchError(
          body?.error?.message ??
            `Could not ${action} reservation. No stock state was altered.`,
        );
        await refresh();
        return;
      }
      const updated = body.data as ReservationRecord;
      setNotice(
        action === "cancel"
          ? `Cancelled ${updated.reference}; ${updated.quantity} pcs returned to reservable stock.`
          : `Marked ${updated.reference} completed; ${updated.quantity} pcs deducted from stock.`,
      );
      await refresh();
    } catch {
      setFetchError("The reservation API could not be reached.");
    } finally {
      setWorkingId(null);
    }
  }

  return (
    <>
      <PageHead
        eyebrow="Holds / Live PostgreSQL / 30-minute window"
        title="RESERVATIONS"
        description={
          isHolder
            ? "Incoming reservations holding stock at your linked facility. Mark active holds completed when parts are collected."
            : "Active 30-minute holds and reservation history. Overdue holds expire automatically and return allocated units to reservable stock."
        }
        actions={
          isHolder ? (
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
          { label: "Active holds", value: fetchError ? "—" : String(counts.ACTIVE).padStart(2, "0") },
          { label: "Completed", value: fetchError ? "—" : String(counts.COMPLETED).padStart(2, "0") },
          { label: "Expired", value: fetchError ? "—" : String(counts.EXPIRED).padStart(2, "0") },
          { label: "Cancelled", value: fetchError ? "—" : String(counts.CANCELLED).padStart(2, "0") },
        ]}
      />
      {noteBanner}
      <Panel
        title={isHolder ? "Incoming inventory reservations" : "Reservation register"}
        meta="Live PostgreSQL · 30-minute hold window · transactional expiry"
        bodyClassName="p-0"
      action={
        <span className="flex items-center gap-3">
          <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
            {loading ? "Refreshing…" : `${rows.length} shown`}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1.5 border border-charcoal/20 px-2.5 py-1 font-mono text-[9px] uppercase tracking-label text-charcoal/65 transition-colors hover:border-charcoal hover:text-charcoal disabled:opacity-40"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            Refresh
          </button>
        </span>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-charcoal/10 px-3 py-2.5 sm:px-4">
        {filterOrder.map((id) => {
          const isActive = filter === id;
          const label =
            id === "all" ? "All" : reservationStatusLabel(id as ReservationStatus);
          return (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              aria-pressed={isActive}
              className={`border px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label transition-colors ${
                isActive
                  ? "border-charcoal bg-charcoal text-ivory"
                  : "border-charcoal/20 bg-white text-charcoal/55 hover:border-charcoal/50 hover:text-charcoal"
              }`}
            >
              {label}
              <span className={isActive ? "ml-1.5 text-safety" : "ml-1.5 text-charcoal/35"}>
                {String(counts[id] ?? 0).padStart(2, "0")}
              </span>
            </button>
          );
        })}
        <div className="relative min-w-[10rem] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-charcoal/35"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search reference, designation, request, or holder"
            aria-label="Search reservations"
            className="w-full border border-charcoal/20 bg-white py-1.5 pl-8 pr-2.5 text-[12px] text-charcoal placeholder:text-charcoal/35 focus:border-charcoal focus:outline-none"
          />
        </div>
      </div>

      {notice ? (
        <p
          role="status"
          className="border-b border-charcoal/10 bg-ivory/60 px-4 py-2 font-mono text-[9px] uppercase tracking-label text-charcoal/70"
        >
          {notice}
        </p>
      ) : null}
      {fetchError ? (
        <p
          role="alert"
          className="border-b border-safety-ink/35 bg-safety/[0.07] px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-safety-ink"
        >
          {fetchError}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title={items.length === 0 ? "No reservations yet" : "No reservations match"}
            copy={
              items.length === 0
                ? isHolder
                  ? "No engineer has reserved stock from your holder yet. Active holds and history will appear here."
                  : "Open a spare request's match results and reserve stock from an eligible T1, T2, or acknowledged T3 card."
                : "Try another status filter or clear your search query."
            }
            action={
              items.length === 0 && !isHolder ? (
                <Link
                  href="/requests"
                  className="font-mono text-[9px] uppercase tracking-label text-safety-ink underline underline-offset-4"
                >
                  Open requests
                </Link>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">
                Live reservations with stock accounting, expiry countdown, and lifecycle actions.
              </caption>
              <thead>
                <tr className="border-b border-charcoal/20 bg-ivory/70">
                  {[
                    "Reservation / Request",
                    "Part / Stock basis",
                    isHolder ? "Engineer / Request" : "Holder",
                    "Qty",
                    "Expiry",
                    "Status",
                    "Action",
                  ].map((heading, index) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`whitespace-nowrap px-3 py-2.5 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/50 ${
                        index === 0 ? "pl-4" : ""
                      } ${index === 6 ? "pr-4 text-right" : ""}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {rows.map((reservation) => {
                  const active = reservation.status === "ACTIVE";
                  const msLeft =
                    nowMs === null
                      ? reservation.remainingSeconds * 1000
                      : Math.max(0, new Date(reservation.expiresAt).getTime() - nowMs);
                  const countdownLabel =
                    nowMs === null
                      ? formatSeconds(reservation.remainingSeconds)
                      : formatCountdown(reservation.expiresAt, nowMs);
                  const expiringSoon = active && msLeft <= 10 * 60 * 1000;
                  const pct = Math.max(
                    0,
                    Math.min(
                      100,
                      (msLeft / (reservation.holdMinutes * 60 * 1000)) * 100,
                    ),
                  );
                  const isExpired = reservation.status === "EXPIRED";

                  return (
                    <tr
                      key={reservation.id}
                      className={`transition-colors hover:bg-ivory/60 ${
                        isExpired
                          ? "bg-charcoal/[0.03]"
                          : expiringSoon
                            ? "bg-safety/[0.05]"
                            : ""
                      }`}
                    >
                      <td className="px-3 py-3 pl-4 align-top">
                        <p className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                          {reservation.reference}
                        </p>
                        <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                          {isHolder ? (
                            reservation.request.reference
                          ) : (
                            <Link
                              href={`/requests/${encodeURIComponent(reservation.request.id)}/matches`}
                              className="underline decoration-charcoal/25 underline-offset-4 hover:text-safety-ink"
                            >
                              {reservation.request.reference}
                            </Link>
                          )}
                          {reservation.matchTier ? ` · ${reservation.matchTier}` : ""}
                        </p>
                        <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {shortTimestamp(reservation.createdAt)}
                        </p>
                      </td>

                      <td className="px-3 py-3 align-top">
                        <p className="font-display text-lg uppercase leading-none tracking-wide">
                          {reservation.inventoryItem.designation}
                        </p>
                        <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/50">
                          {reservation.inventoryItem.manufacturer} ·{" "}
                          {reservation.inventoryItem.condition}
                        </p>
                        <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                          {verificationBadgeLabel(reservation)}
                          {reservation.t3Acknowledged ? " · T3 accepted" : ""}
                        </p>
                      </td>

                      <td className="px-3 py-3 align-top text-[12px] text-charcoal/70">
                        {isHolder ? (
                          <div>
                            <p className="font-medium text-charcoal">
                              {reservation.engineer.name}
                            </p>
                            <p className="mt-0.5 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                              {reservation.request.urgency.replaceAll("_", " ")}
                              {reservation.request.machineLine
                                ? ` · ${reservation.request.machineLine}`
                                : ""}
                            </p>
                          </div>
                        ) : (
                          <div>
                            <p className="font-medium text-charcoal">
                              {reservation.holder.code} · {reservation.holder.name}
                            </p>
                            <p className="mt-0.5 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                              Remaining reservable:{" "}
                              {reservation.inventoryItem.remainingReservableQuantity} pcs
                            </p>
                          </div>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 align-top font-mono text-[12px] tabular-nums text-charcoal">
                        {String(reservation.quantity).padStart(2, "0")} pcs
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 align-top">
                        {active ? (
                          <div>
                            <p
                              className={`font-mono text-[10px] uppercase tracking-label ${
                                expiringSoon ? "text-safety-ink" : "text-charcoal"
                              }`}
                            >
                              In {countdownLabel}
                            </p>
                            <p className="mt-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                              {shortTimestamp(reservation.expiresAt)}
                            </p>
                            <div className="mt-1.5 h-1 w-24 bg-charcoal/10">
                              <div
                                className="h-full bg-safety"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <div>
                            <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/50">
                              {shortTimestamp(reservation.expiresAt)}
                            </p>
                            {reservation.completedAt ? (
                              <p className="mt-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                                Completed {shortTimestamp(reservation.completedAt)}
                              </p>
                            ) : reservation.cancelledAt ? (
                              <p className="mt-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                                Cancelled {shortTimestamp(reservation.cancelledAt)}
                              </p>
                            ) : reservation.expiredAt ? (
                              <p className="mt-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                                Stock released
                              </p>
                            ) : null}
                          </div>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 align-top">
                        <StatusPill tone={statusTone[reservation.status]}>
                          {reservationStatusLabel(reservation.status)}
                        </StatusPill>
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 pr-4 align-top text-right">
                        {active ? (
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {canComplete ? (
                              <button
                                type="button"
                                disabled={workingId === reservation.id}
                                onClick={() => void runAction(reservation.id, "complete")}
                                className="inline-flex items-center gap-1 border border-charcoal bg-charcoal px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label text-ivory transition-colors hover:bg-charcoal/85 disabled:opacity-40"
                              >
                                <Check aria-hidden="true" className="h-3 w-3" />
                                {workingId === reservation.id ? "Working…" : "Complete"}
                              </button>
                            ) : null}
                            {canCancel ? (
                              <button
                                type="button"
                                disabled={workingId === reservation.id}
                                onClick={() => void runAction(reservation.id, "cancel")}
                                className="inline-flex items-center gap-1 border border-charcoal/25 bg-white px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-ivory disabled:opacity-40"
                              >
                                <X aria-hidden="true" className="h-3 w-3" />
                                {workingId === reservation.id ? "Working…" : "Cancel"}
                              </button>
                            ) : null}
                          </div>
                        ) : (
                          <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                            Closed
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-charcoal/10 xl:hidden">
            {rows.map((reservation) => {
              const active = reservation.status === "ACTIVE";
              return (
                <li key={reservation.id} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                        {reservation.reference} · {reservation.request.reference}
                      </p>
                      <p className="mt-1 font-display text-xl uppercase leading-none tracking-wide">
                        {reservation.inventoryItem.designation}
                      </p>
                    </div>
                    <StatusPill tone={statusTone[reservation.status]}>
                      {reservationStatusLabel(reservation.status)}
                    </StatusPill>
                  </div>

                  <p className="mt-2 text-[11px] text-charcoal/60">
                    {isHolder
                      ? `${reservation.engineer.name} · ${reservation.quantity} pcs`
                      : `${reservation.holder.code} · ${reservation.quantity} pcs`}
                    {" · "}
                    {verificationBadgeLabel(reservation)}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 pt-2">
                    <span className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/50">
                      <Clock3 aria-hidden="true" className="h-2.5 w-2.5" />
                      {active
                        ? `Expires in ${
                            nowMs === null
                              ? formatSeconds(reservation.remainingSeconds)
                              : formatCountdown(reservation.expiresAt, nowMs)
                          }`
                        : shortTimestamp(reservation.expiresAt)}
                    </span>

                    {active ? (
                      <div className="flex gap-1.5">
                        {canComplete ? (
                          <button
                            type="button"
                            disabled={workingId === reservation.id}
                            onClick={() => void runAction(reservation.id, "complete")}
                            className="border border-charcoal bg-charcoal px-2.5 py-1 font-mono text-[8px] uppercase tracking-label text-ivory disabled:opacity-40"
                          >
                            Complete
                          </button>
                        ) : null}
                        {canCancel ? (
                          <button
                            type="button"
                            disabled={workingId === reservation.id}
                            onClick={() => void runAction(reservation.id, "cancel")}
                            className="border border-charcoal/25 px-2.5 py-1 font-mono text-[8px] uppercase tracking-label text-charcoal disabled:opacity-40"
                          >
                            Cancel
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/15 px-3 py-2.5 sm:px-4">
        <p className="flex items-center gap-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
          <TriangleAlert aria-hidden="true" className="h-3 w-3 text-safety-ink" />
          Expired 30-minute holds release stock automatically and transactionally.
        </p>
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          Holder-reported stock distinguished from physically verified
        </p>
      </div>
    </Panel>
    </>
  );
}
