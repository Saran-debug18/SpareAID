import Link from "next/link";
import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { DemoNote } from "@/components/app/empty-state";
import { PageHead } from "@/components/app/page-head";
import { Panel } from "@/components/app/panel";
import { btn } from "@/components/app/button-styles";
import { getSessionUser } from "~/lib/auth";
import { MetricStrip } from "@/components/dashboard/metric-strip";
import { InventorySnapshot } from "@/components/dashboard/inventory-snapshot";
import { LiveReservationsPanel } from "@/components/dashboard/live-reservations-panel";
import { TelegramConnectPanel } from "@/components/dashboard/telegram-connect-panel";
import { SourcingChart } from "@/components/dashboard/sourcing-chart";
import { VerificationFeed } from "@/components/dashboard/verification-feed";
import { RequestTable } from "@/components/requests/request-table";
import type { ReservationRecord } from "@/components/reservations/types";
import { demoRequests } from "@/lib/spareaid-data";
import { fetchApi } from "~/lib/server-api";

export const metadata: Metadata = {
  title: "Operations overview",
};

export default async function DashboardPage() {
  const user = await getSessionUser();
  const reservationsResult = user
    ? await fetchApi<ReservationRecord[]>("/api/reservations?page=1&pageSize=10")
    : null;

  return (
    <div>
      <PageHead
        eyebrow="Console / Demo environment / 13 Dec 2026"
        title="OPERATIONS OVERVIEW"
        description="Monitor spare-part requests, inventory availability and sourcing activity."
        actions={
          <Link href="/requests/new" className={btn.solid}>
            <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
            Find a spare
          </Link>
        }
      />

      <MetricStrip />

      <div className="mt-4">
        <LiveReservationsPanel
          reservations={reservationsResult?.ok ? reservationsResult.data : []}
          userRole={user?.role ?? "ENGINEER"}
          errorMessage={
            reservationsResult && !reservationsResult.ok
              ? reservationsResult.message
              : null
          }
        />
      </div>

      <div className="mt-4">
        <Panel
          title="Active sourcing requests"
          meta="04 open · 02 line stopped"
          bodyClassName="p-0"
          action={
            <Link
              href="/requests"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/55 transition-colors hover:text-charcoal"
            >
              All requests →
            </Link>
          }
        >
          <RequestTable rows={demoRequests.slice(0, 4)} tableFrom="xl" />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/15 px-4 py-2.5 sm:px-5">
            <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Sorted by last update · demo request log
            </p>
            <Link
              href="/requests/SR-2418/matches"
              className="font-mono text-[8px] uppercase tracking-label text-safety-ink hover:underline"
            >
              Open SR-2418 match set
            </Link>
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <VerificationFeed className="lg:col-span-7" />
        <InventorySnapshot className="lg:col-span-5" />
      </div>

      <div className="mt-4">
        <SourcingChart />
      </div>

      {user?.role === "HOLDER" ? (
        <div className="mt-4">
          <TelegramConnectPanel />
        </div>
      ) : null}

      <DemoNote className="mt-4" tone="accent">
        DEMO — Metrics, requests, holder answers and reservations on this screen are
        illustrative. No live database, inventory feed or messaging channel is
        connected.
      </DemoNote>
    </div>
  );
}
