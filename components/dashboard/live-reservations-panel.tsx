import Link from "next/link";
import { Panel } from "@/components/app/panel";
import { StatusPill } from "@/components/app/status-pill";
import {
  reservationStatusLabel,
  shortTimestamp,
  type ReservationRecord,
} from "@/components/reservations/types";

export function LiveReservationsPanel({
  reservations,
  userRole,
  errorMessage,
}: {
  reservations: ReservationRecord[];
  userRole: string;
  errorMessage: string | null;
}) {
  const isHolder = userRole === "HOLDER";
  const activeCount = reservations.filter((r) => r.status === "ACTIVE").length;

  return (
    <Panel
      title={isHolder ? "Incoming live reservations" : "Live stock reservations"}
      meta={`${String(activeCount).padStart(2, "0")} active · 30 min hold window`}
      bodyClassName="p-0"
      action={
        <Link
          href="/reservations"
          className="font-mono text-[9px] uppercase tracking-label text-charcoal/55 transition-colors hover:text-charcoal"
        >
          Manage reservations →
        </Link>
      }
    >
      {errorMessage ? (
        <p className="px-4 py-3 font-mono text-[9px] uppercase tracking-label text-safety-ink">
          {errorMessage}
        </p>
      ) : reservations.length === 0 ? (
        <p className="px-4 py-4 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          {isHolder
            ? "No reservations on your inventory yet."
            : "No live reservations yet. Reserve from an eligible match card."}
        </p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {reservations.slice(0, 5).map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
            >
              <div className="min-w-0">
                <p className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                  {r.reference} · {r.inventoryItem.designation} · {r.quantity} pcs
                </p>
                <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                  {isHolder ? `Engineer ${r.engineer.name}` : `Holder ${r.holder.code}`}
                  {" · "}
                  Request {r.request.reference}
                  {" · "}
                  Expires {shortTimestamp(r.expiresAt)}
                </p>
              </div>
              <StatusPill
                tone={
                  r.status === "ACTIVE"
                    ? "solid"
                    : r.status === "COMPLETED"
                      ? "positive"
                      : r.status === "EXPIRED"
                        ? "negative"
                        : "muted"
                }
              >
                {reservationStatusLabel(r.status)}
              </StatusPill>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
