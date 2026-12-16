"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, Check, ShieldAlert, X } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { StatusPill } from "@/components/app/status-pill";
import {
  formatCountdown,
  reservationStatusLabel,
  type ReservationRecord,
} from "@/components/reservations/types";

type Props = {
  requestId: string;
  inventoryItemId: string;
  requestedQuantity: number;
  remainingReservable: number;
  physicallyVerifiedQuantity: number | null;
  tier: string;
  reservations: ReservationRecord[];
  onChanged: () => Promise<void>;
};

function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rsv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ReserveStockPanel({
  requestId,
  inventoryItemId,
  requestedQuantity,
  remainingReservable,
  physicallyVerifiedQuantity,
  tier,
  reservations,
  onChanged,
}: Props) {
  const defaultQty = Math.max(1, Math.min(requestedQuantity, remainingReservable));
  const [quantity, setQuantity] = useState<string>(String(defaultQty));
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const idempotencyRef = useRef<string>(newIdempotencyKey());
  const expiredSyncRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setQuantity((current) => {
      const parsed = Number(current);
      if (remainingReservable <= 0) return "0";
      if (!Number.isInteger(parsed) || parsed < 1) return String(defaultQty);
      if (parsed > remainingReservable) return String(remainingReservable);
      return current;
    });
  }, [defaultQty, remainingReservable]);

  const activeReservations = reservations.filter((r) => r.status === "ACTIVE");
  const hasActive = activeReservations.length > 0;

  useEffect(() => {
    setNowMs(Date.now());
  }, [reservations]);

  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      const justExpired = activeReservations.some(
        (r) =>
          new Date(r.expiresAt).getTime() <= currentNow &&
          !expiredSyncRef.current.has(r.id),
      );
      if (justExpired) {
        for (const r of activeReservations) {
          if (new Date(r.expiresAt).getTime() <= currentNow) {
            expiredSyncRef.current.add(r.id);
          }
        }
        void onChanged();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [hasActive, activeReservations, onChanged]);

  async function handleReserve() {
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      setError("Enter a whole quantity of 1 or more.");
      return;
    }
    if (qty > remainingReservable) {
      setError(`Only ${remainingReservable} pcs remaining reservable.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch("/api/reservations", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": idempotencyRef.current,
        },
        body: JSON.stringify({
          requestId,
          inventoryItemId,
          quantity: qty,
          idempotencyKey: idempotencyRef.current,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setError(
          body?.error?.message ??
            "The reservation could not be created. No stock was allocated.",
        );
        return;
      }

      const saved = body.data as ReservationRecord;
      idempotencyRef.current = newIdempotencyKey();
      setNowMs(Date.now());
      setNotice(
        `Held ${saved.quantity} pcs under ${saved.reference} for ${saved.holdMinutes} min.`,
      );
      await onChanged();
    } catch {
      setError("The API could not be reached. No stock was reserved.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(reservationId: string) {
    setCancellingId(reservationId);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/reservations/${encodeURIComponent(reservationId)}/cancel`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setError(body?.error?.message ?? "Could not cancel reservation.");
        await onChanged();
        return;
      }
      setNotice(`Reservation ${body.data.reference} cancelled and stock released.`);
      await onChanged();
    } catch {
      setError("The API could not be reached. Could not cancel reservation.");
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="border-t border-charcoal/15 bg-ivory/30 px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/50">
            30-minute reservation hold ·{" "}
            {physicallyVerifiedQuantity !== null
              ? `Physically verified (${physicallyVerifiedQuantity} pcs)`
              : "Holder-reported stock (not physically verified)"}
            {tier === "T3" ? " · T3 compatibility accepted" : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/65">
            <span>Qty</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, remainingReservable)}
              step={1}
              value={quantity}
              disabled={submitting || remainingReservable <= 0}
              onChange={(event) => {
                setQuantity(event.target.value);
                idempotencyRef.current = newIdempotencyKey();
                setError(null);
              }}
              aria-label={`Reserve quantity for ${inventoryItemId}`}
              className="w-16 border border-charcoal/25 bg-white px-2 py-1.5 font-mono text-[11px] tabular-nums text-charcoal focus:border-charcoal focus:outline-none disabled:bg-charcoal/5"
            />
          </label>
          <button
            type="button"
            disabled={submitting || remainingReservable <= 0}
            onClick={handleReserve}
            className={`${btn.solid} px-3 py-2 text-[9px] disabled:cursor-not-allowed disabled:border-charcoal/20 disabled:bg-charcoal/10 disabled:text-charcoal/35`}
          >
            <CalendarClock aria-hidden="true" className="h-3 w-3" />
            {submitting
              ? "Reserving…"
              : remainingReservable <= 0
                ? "No stock left"
                : "Reserve stock"}
          </button>
        </div>
      </div>

      {activeReservations.length > 0 ? (
        <ul className="mt-2.5 space-y-1.5 border-t border-charcoal/10 pt-2.5">
          {activeReservations.map((reservation) => {
            const countdown =
              nowMs === null
                ? `${String(Math.floor(reservation.remainingSeconds / 60)).padStart(2, "0")}:${String(reservation.remainingSeconds % 60).padStart(2, "0")}`
                : formatCountdown(reservation.expiresAt, nowMs);
            return (
              <li
                key={reservation.id}
                className="flex flex-wrap items-center justify-between gap-2 border border-charcoal/20 bg-white px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone="solid">
                    {reservationStatusLabel(reservation.status)}
                  </StatusPill>
                  <span className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                    {reservation.reference} · {reservation.quantity} pcs
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-label text-safety-ink">
                    Expires in {countdown}
                  </span>
                  {!reservation.physicallyVerifiedAtReservation ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[8px] uppercase tracking-label text-charcoal/50">
                      <ShieldAlert aria-hidden="true" className="h-2.5 w-2.5" />
                      Holder-reported
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={cancellingId === reservation.id}
                  onClick={() => handleCancel(reservation.id)}
                  className="inline-flex items-center gap-1 border border-charcoal/25 px-2.5 py-1 font-mono text-[8px] uppercase tracking-label text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-ivory disabled:opacity-40"
                >
                  <X aria-hidden="true" className="h-2.5 w-2.5" />
                  {cancellingId === reservation.id ? "Cancelling…" : "Cancel hold"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-safety-ink"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="mt-2 flex items-center gap-1.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/70"
        >
          <Check aria-hidden="true" className="h-3 w-3 text-safety-ink" />
          {notice}
        </p>
      ) : null}
    </div>
  );
}
