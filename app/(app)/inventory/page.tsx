import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import { ImportPanel } from "@/components/inventory/import-panel";
import { InventoryBrowser } from "@/components/inventory/inventory-browser";
import { inventorySnapshot } from "@/lib/spareaid-data";

export const metadata: Metadata = {
  title: "Inventory",
};

export default function InventoryPage() {
  return (
    <div>
      <PageHead
        eyebrow="Stock records / Demo environment"
        title="INVENTORY"
        description="Recorded, reserved and available quantity for your own stock. A stale record is marked before it is used in a match."
        actions={
          <Link href="/verification" className={btn.outline}>
            Verification queue
          </Link>
        }
        meta={[
          { label: "Total records", value: String(inventorySnapshot.totalRecords) },
          { label: "Need a check", value: "06" },
          { label: "Updated today", value: "09" },
          { label: "Rows in demo", value: "07" },
        ]}
      />

      <ImportPanel />

      <div className="mt-3">
        <InventoryBrowser />
      </div>

      <DemoNote className="mt-4">
        Your inventory only. Other holders&apos; stock is never shown. All quantities,
        bins and timestamps are demo values. No file upload or database write occurs.
      </DemoNote>
    </div>
  );
}
