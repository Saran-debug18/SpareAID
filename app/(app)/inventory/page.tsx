import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote, EmptyState } from "@/components/app/empty-state";
import { AccessDenied } from "@/components/app/access-denied";
import { InventoryPageClient } from "@/components/inventory/inventory-page-client";
import type { HolderSummary, InventoryRecord } from "@/components/inventory/types";
import { requirePageUser } from "~/lib/auth";
import { fetchApi } from "~/lib/server-api";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  const user = await requirePageUser("/inventory");

  if (user.role !== "HOLDER" && user.role !== "ADMIN") {
    return (
      <div>
        <PageHead
          eyebrow="Stock records / Access control"
          title="INVENTORY"
          description="Inventory management is limited to holder accounts and administrators."
        />
        <AccessDenied copy="Engineer accounts cannot open holder inventory. Create a spare request to see matching stock through MA-1.2." />
      </div>
    );
  }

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
        eyebrow="Stock records / Live database / Signed-in scope"
        title="INVENTORY"
        description={
          user.role === "HOLDER"
            ? "Stock for your linked holder only. Writes are tied to your signed-in account. Available means confirmed minus reserved. A stale record is marked before it is used in a match."
            : "Read-only view for administrators. Every holder's stock from PostgreSQL. Holder accounts are the only role that can add or edit stock."
        }
        actions={
          <>
            {user.role === "HOLDER" ? (
              <Link href="/inventory/import" className={btn.solid}>
                Import CSV / Excel
              </Link>
            ) : null}
            <Link href="/verification" className={btn.outline}>Verification queue</Link>
          </>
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
          canEdit={user.role === "HOLDER"}
          canRegister={user.role === "ADMIN"}
        />
      )}

      <DemoNote className="mt-4">
        {user.role === "HOLDER"
          ? `Signed in as ${user.email}. You can read and edit only the stock of holder ${user.holder?.code ?? "—"}. Private holder contact details, coordinates and the name of the person who checked stock are never shown here.`
          : "Administrator read-only view of holder stock. Inventory changes are audited with the acting holder account. Private holder contact details, coordinates and the name of the person who checked stock are never shown here."}
      </DemoNote>
    </div>
  );
}
