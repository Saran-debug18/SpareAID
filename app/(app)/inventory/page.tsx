import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote, EmptyState } from "@/components/app/empty-state";
import { InventoryPageClient } from "@/components/inventory/inventory-page-client";
import type { HolderSummary, InventoryRecord } from "@/components/inventory/types";
import { fetchApi } from "~/lib/server-api";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  const [inventory, holders] = await Promise.all([
    fetchApi<InventoryRecord[]>("/api/inventory?page=1&pageSize=100"),
    fetchApi<HolderSummary[]>("/api/holders"),
  ]);

  const total = inventory.ok ? Number(inventory.meta?.total ?? inventory.data.length) : 0;
  const stale = inventory.ok ? inventory.data.filter((r) => r.freshness.stale).length : 0;
  const updatedToday = inventory.ok
    ? inventory.data.filter((r) => {
        const d = new Date(r.updatedAt);
        const now = new Date();
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      }).length
    : 0;
  const activeHolders = holders.ok ? holders.data.filter((h) => h.active).length : 0;

  return (
    <div>
      <PageHead
        eyebrow="Stock records / Live database"
        title="INVENTORY"
        description="Holder-reported and physically checked quantities from PostgreSQL. Available means confirmed minus reserved. A stale record is marked before it is used in a match."
        actions={
          <Link href="/verification" className={btn.outline}>Verification queue</Link>
        }
        meta={[
          { label: "Total records", value: inventory.ok ? String(total) : "—" },
          { label: "Need a check", value: inventory.ok ? String(stale).padStart(2, "0") : "—" },
          { label: "Updated today", value: inventory.ok ? String(updatedToday).padStart(2, "0") : "—" },
          { label: "Active holders", value: holders.ok ? String(activeHolders).padStart(2, "0") : "—" },
        ]}
      />

      {!inventory.ok || !holders.ok ? (
        <EmptyState
          title="Inventory unavailable"
          copy={
            !inventory.ok
              ? `${inventory.message} No demo data is shown as a fallback.`
              : "The holder list could not be loaded. No demo data is shown as a fallback."
          }
          action={
            <Link href="/inventory" className={`${btn.dark} px-3 py-1.5`}>Try again</Link>
          }
        />
      ) : (
        <InventoryPageClient
          initialItems={inventory.data}
          initialTotal={total}
          holders={holders.data}
          loadError={null}
        />
      )}

      <DemoNote className="mt-4">
        No authentication exists yet. Any person who can reach this app can edit stock.
        Do not expose it publicly until sign-in and holder scoping exist. Private holder
        contact details, coordinates and the name of the person who checked stock are
        never shown here.
      </DemoNote>
    </div>
  );
}
