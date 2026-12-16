import Link from "next/link";
import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { Panel } from "@/components/app/panel";
import { btn } from "@/components/app/button-styles";
import { MetricStrip } from "@/components/dashboard/metric-strip";
import { InventorySnapshot } from "@/components/dashboard/inventory-snapshot";
import { LiveReservationsPanel } from "@/components/dashboard/live-reservations-panel";
import { TelegramConnectPanel } from "@/components/dashboard/telegram-connect-panel";
import { SourcingChart } from "@/components/dashboard/sourcing-chart";
import { VerificationFeed } from "@/components/dashboard/verification-feed";
import { RequestTable } from "@/components/requests/request-table";
import { requirePageUser } from "~/lib/auth";
import { getDashboardOverview } from "~/lib/console/queries";
import { getDb } from "~/lib/db";

export const metadata: Metadata = {
  title: "Operations overview",
};

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requirePageUser("/dashboard");
  const overview = await getDashboardOverview(getDb(), user);
  const isHolder = user.role === "HOLDER";

  return (
    <div>
      <PageHead
        eyebrow={`Console / Live database / ${user.role}`}
        title="OPERATIONS OVERVIEW"
        description={
          isHolder
            ? "Monitor your holder stock, incoming reservations, and verification checks from PostgreSQL."
            : "Monitor your spare-part requests, active stock reservations, verification checks, and network availability from PostgreSQL."
        }
        actions={
          isHolder ? (
            <Link href="/inventory" className={btn.solid}>
              Open inventory
            </Link>
          ) : (
            <Link href="/requests/new" className={btn.solid}>
              <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
              Find a spare
            </Link>
          )
        }
      />

      <MetricStrip metrics={overview.metrics} />

      <div className="mt-4">
        <LiveReservationsPanel
          reservations={overview.reservations}
          userRole={user.role}
          errorMessage={null}
        />
      </div>

      {overview.recentRequests !== null ? (
        <div className="mt-4">
          <Panel
            title={user.role === "ENGINEER" ? "My recent spare requests" : "Recent spare requests"}
            meta={`${String(overview.recentRequests.length).padStart(2, "0")} shown · sorted by last update`}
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
            <RequestTable rows={overview.recentRequests} tableFrom="xl" />
          </Panel>
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <VerificationFeed items={overview.verificationFeed} className="lg:col-span-7" />
        <InventorySnapshot
          snapshot={overview.inventorySnapshot}
          userRole={user.role}
          className="lg:col-span-5"
        />
      </div>

      <div className="mt-4">
        <SourcingChart data={overview.sourcingChart} />
      </div>

      {isHolder ? (
        <div className="mt-4">
          <TelegramConnectPanel />
        </div>
      ) : null}

      <p className="mt-4 border-t border-charcoal/15 pt-3 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
        All metrics, requests, reservations, inventory counts, and verification activity
        come directly from PostgreSQL scoped to your signed-in role. Telegram bot
        delivery is not live yet.
      </p>
    </div>
  );
}
