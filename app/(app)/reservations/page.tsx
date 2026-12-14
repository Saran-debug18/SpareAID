import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import { ReservationsView } from "@/components/reservations/reservations-view";

export const metadata: Metadata = {
  title: "Reservations",
};

export default function ReservationsPage() {
  return (
    <div>
      <PageHead
        eyebrow="Holds / Demo environment"
        title="RESERVATIONS"
        description="A reservation holds confirmed stock for a short window. The expiry time is the important number."
        actions={
          <Link href="/requests/SR-2418/matches" className={btn.outline}>
            Open match set
          </Link>
        }
        meta={[
          { label: "Active holds", value: "02" },
          { label: "Expires under 2 h", value: "01" },
          { label: "Expired", value: "02" },
          { label: "Completed", value: "01" },
        ]}
      />

      <DemoNote className="mb-3" tone="accent">
        DEMO — Reservation records are illustrative. No stock is held and no holder is
        notified. Holds in this demo last 4 hours.
      </DemoNote>

      <ReservationsView />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 pt-4">
        <p className="max-w-xl font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
          Status rules — Active: hold is valid. Completed: stock collected. Expired:
          hold passed its time. Released: engineer cancelled the hold.
        </p>
        <Link href="/requests/new" className={btn.solid}>
          <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
          Find a spare
        </Link>
      </div>
    </div>
  );
}
