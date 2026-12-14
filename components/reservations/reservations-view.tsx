"use client";

import { useMemo, useState } from "react";
import { Clock3, TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { Panel } from "@/components/app/panel";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import {
  demoReservations,
  formatHold,
  reservationStatusLabel,
  type Reservation,
  type ReservationStatus,
} from "@/lib/spareaid-data";

type FilterId = "all" | ReservationStatus;

const filterOrder: FilterId[] = ["all", "active", "completed", "expired", "released"];

const statusTone: Record<ReservationStatus, PillTone> = {
  active: "solid",
  completed: "neutral",
  expired: "negative",
  released: "muted",
};

const statusOrder: Record<ReservationStatus, number> = {
  active: 0,
  completed: 1,
  expired: 2,
  released: 3,
};

function expiryLabel(reservation: Reservation) {
  if (reservation.status === "active") {
    return reservation.minutesLeft <= 0
      ? "Expired now"
      : `In ${formatHold(reservation.minutesLeft)}`;
  }
  if (reservation.status === "expired") {
    return `Expired ${formatHold(reservation.minutesLeft)} ago`;
  }
  return reservation.expiresAt;
}

export function ReservationsView() {
  const [filter, setFilter] = useState<FilterId>("all");

  const counts = useMemo(() => {
    const map = { all: demoReservations.length } as Record<FilterId, number>;
    for (const reservation of demoReservations) {
      map[reservation.status] = (map[reservation.status] ?? 0) + 1;
    }
    return map;
  }, []);

  const rows = useMemo(() => {
    const base =
      filter === "all"
        ? demoReservations
        : demoReservations.filter((reservation) => reservation.status === filter);
    return [...base].sort((a, b) => {
      if (a.status !== b.status) return statusOrder[a.status] - statusOrder[b.status];
      return b.minutesLeft - a.minutesLeft;
    });
  }, [filter]);

  return (
    <Panel
      title="Reservation register"
      meta="Holds on demo stock · 4 h hold window"
      bodyClassName="p-0"
      action={
        <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          {rows.length} shown
        </span>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-charcoal/10 px-3 py-2.5 sm:px-4">
        {filterOrder.map((id) => {
          const isActive = filter === id;
          const label = id === "all" ? "All" : reservationStatusLabel(id);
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
      </div>

      {rows.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title="No reservation in this state"
            copy="Choose another filter. Expired holds stay visible so the record is complete."
          />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[860px] border-collapse text-left">
              <caption className="sr-only">
                Demo reservations with created and expiry timestamps.
              </caption>
              <thead>
                <tr className="border-b border-charcoal/20 bg-ivory/70">
                  {[
                    "Reservation",
                    "Part designation",
                    "Holder",
                    "Qty",
                    "Created",
                    "Expiry",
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
                {rows.map((reservation) => {
                  const expiringSoon =
                    reservation.status === "active" && reservation.minutesLeft <= 60;
                  const expired = reservation.status === "expired";
                  const pct = Math.max(
                    0,
                    Math.min(100, (reservation.minutesLeft / reservation.holdMinutes) * 100),
                  );

                  return (
                    <tr
                      key={reservation.id}
                      className={`transition-colors hover:bg-ivory/60 ${
                        expired
                          ? "bg-charcoal/[0.04]"
                          : expiringSoon
                            ? "bg-safety/[0.05]"
                            : ""
                      }`}
                    >
                      <td className="px-4 py-3 pl-5 align-top">
                        <p className="font-mono text-[10px] uppercase tracking-label">
                          {reservation.id}
                        </p>
                        <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                          {reservation.requestId}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-display text-lg uppercase leading-none tracking-wide">
                          {reservation.designation}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top text-[12px] text-charcoal/65">
                        {reservation.holder}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] tabular-nums">
                        {String(reservation.quantity).padStart(2, "0")}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[9px] uppercase tracking-label text-charcoal/50">
                        {reservation.createdAt}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <p
                          className={`font-mono text-[9px] uppercase tracking-label ${
                            expired
                              ? "text-charcoal line-through decoration-charcoal/40"
                              : expiringSoon
                                ? "text-safety-ink"
                                : "text-charcoal/60"
                          }`}
                        >
                          {expiryLabel(reservation)}
                        </p>
                        <p className="mt-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {reservation.expiresAt}
                        </p>
                        {reservation.status === "active" ? (
                          <div className="mt-1.5 h-1 w-24 bg-charcoal/10">
                            <div
                              className="h-full bg-safety"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 pr-5 align-top text-right">
                        <StatusPill tone={statusTone[reservation.status]}>
                          {reservationStatusLabel(reservation.status)}
                        </StatusPill>
                        {expired ? (
                          <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/50">
                            Stock released
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-charcoal/10 xl:hidden">
            {rows.map((reservation) => {
              const expiringSoon =
                reservation.status === "active" && reservation.minutesLeft <= 60;
              const expired = reservation.status === "expired";
              const pct = Math.max(
                0,
                Math.min(100, (reservation.minutesLeft / reservation.holdMinutes) * 100),
              );

              return (
                <li
                  key={reservation.id}
                  className={`px-4 py-3.5 ${
                    expired ? "bg-charcoal/[0.04]" : expiringSoon ? "bg-safety/[0.05]" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                        {reservation.id} · {reservation.requestId}
                      </p>
                      <p className="mt-1 font-display text-xl uppercase leading-none tracking-wide">
                        {reservation.designation}
                      </p>
                    </div>
                    <StatusPill tone={statusTone[reservation.status]}>
                      {reservationStatusLabel(reservation.status)}
                    </StatusPill>
                  </div>

                  <p className="mt-2 text-[11px] text-charcoal/55">
                    {reservation.holder} · {reservation.quantity} pcs
                  </p>

                  <div className="mt-2.5 border-t border-charcoal/10 pt-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                        <Clock3 aria-hidden="true" className="h-2.5 w-2.5" />
                        {expiryLabel(reservation)}
                      </span>
                      <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                        {reservation.expiresAt}
                      </span>
                    </div>
                    {reservation.status === "active" ? (
                      <div className="mt-1.5 h-1 w-full bg-charcoal/10">
                        <div className="h-full bg-safety" style={{ width: `${pct}%` }} />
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
          Expired holds are never extended automatically. The stock returns to the holder.
        </p>
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          Demo data · no stock is held
        </p>
      </div>
    </Panel>
  );
}
