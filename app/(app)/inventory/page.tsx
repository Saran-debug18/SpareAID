import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote, EmptyState } from "@/components/app/empty-state";
import { AccessDenied } from "@/components/app/access-denied";
import { InventoryPageClient } from "@/components/inventory/inventory-page-client";
import type { HolderSummary, InventoryRecord } from "@/components/inventory/types";
import { requirePageUser } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { listPublicHolders, listScopedInventory, ScopedAccessError } from "~/lib/inventory/queries";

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

  const db = getDb();
  let inventoryItems: InventoryRecord[] = [];
  let holderItems: HolderSummary[] = [];
  let total = 0;
  let inventoryError: string | null = null;
  let holdersError: string | null = null;

  await Promise.all([
    listScopedInventory(db, user, { page: 1, pageSize: 100 })
      .then((res) => {
        inventoryItems = res.items as InventoryRecord[];
        total = res.meta.total;
      })
      .catch((err) => {
        inventoryError =
          err instanceof ScopedAccessError
            ? err.message
            : "Inventory could not be loaded.";
      }),
    listPublicHolders(db, user)
      .then((res) => {
        holderItems = res as HolderSummary[];
      })
      .catch((err) => {
        holdersError =
          err instanceof ScopedAccessError
            ? err.message
            : "The holder list could not be loaded.";
      }),
  ]);

  const inventoryOk = inventoryError === null;
  const holdersOk = holdersError === null;
  const stale = inventoryOk ? inventoryItems.filter((r) => r.freshness.stale).length : 0;
  const updatedToday = inventoryOk
    ? inventoryItems.filter((r) => {
        const d = new Date(r.updatedAt);
        const now = new Date();
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      }).length
    : 0;
  const activeHolders = holdersOk ? holderItems.filter((h) => h.active).length : 0;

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
          { label: "Total records", value: inventoryOk ? String(total) : "—" },
          { label: "Need a check", value: inventoryOk ? String(stale).padStart(2, "0") : "—" },
          { label: "Updated today", value: inventoryOk ? String(updatedToday).padStart(2, "0") : "—" },
          { label: "Active holders", value: holdersOk ? String(activeHolders).padStart(2, "0") : "—" },
        ]}
      />

      {!inventoryOk || !holdersOk ? (
        <EmptyState
          title="Inventory unavailable"
          copy={
            !inventoryOk
              ? `${inventoryError} No demo data is shown as a fallback.`
              : `${holdersError} No demo data is shown as a fallback.`
          }
          action={
            <Link href="/inventory" className={`${btn.dark} px-3 py-1.5`}>Try again</Link>
          }
        />
      ) : (
        <InventoryPageClient
          initialItems={inventoryItems}
          initialTotal={total}
          holders={holderItems}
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
