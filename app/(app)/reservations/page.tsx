import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import { ReservationsView } from "@/components/reservations/reservations-view";
import type { ReservationRecord } from "@/components/reservations/types";
import { requirePageUser } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { listReservations, ReservationServiceError } from "~/lib/reservations/service";

export const metadata: Metadata = {
  title: "Reservations",
};

export const dynamic = "force-dynamic";

export default async function ReservationsPage() {
  const user = await requirePageUser("/reservations");
  let rows: ReservationRecord[] = [];
  let loadError: string | null = null;
  try {
    const result = await listReservations(getDb(), {
      actor: user,
      page: 1,
      pageSize: 100,
    });
    rows = result.items;
  } catch (error) {
    loadError =
      error instanceof ReservationServiceError
        ? error.message
        : "Reservations could not be loaded.";
  }

  const isHolder = user.role === "HOLDER";

  return (
    <div>
      <ReservationsView
        initialReservations={rows}
        userRole={user.role}
        loadError={loadError}
        noteBanner={
          <DemoNote className="mb-3" tone="accent">
            LIVE — Reservations are persisted in PostgreSQL with row-level stock locking.
            Holder-reported stock is never labelled physically verified without an explicit
            physical check.
          </DemoNote>
        }
      />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 pt-4">
        <p className="max-w-xl font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
          Status rules — Active: hold valid for 30 min. Completed: stock handed over and
          deducted. Expired: window elapsed and stock released. Cancelled: engineer
          released the hold early.
        </p>
        {!isHolder ? (
          <Link href="/requests/new" className={btn.solid}>
            <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
            Find a spare
          </Link>
        ) : null}
      </div>
    </div>
  );
}
