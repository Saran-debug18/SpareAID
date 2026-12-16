import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { EmptyState } from "@/components/app/empty-state";
import { AccessDenied } from "@/components/app/access-denied";
import { InventoryImportWorkspace } from "@/components/inventory/inventory-import-workspace";
import type { ImportBatchSummaryDto } from "~/lib/import/dto";
import { listHolderImportBatches } from "~/lib/import/queries";
import { requirePageUser } from "~/lib/auth";
import { getDb } from "~/lib/db";

export const metadata: Metadata = { title: "Import inventory" };
export const dynamic = "force-dynamic";

export default async function InventoryImportPage() {
  const user = await requirePageUser("/inventory/import");

  if (user.role !== "HOLDER") {
    return (
      <div>
        <PageHead
          eyebrow="Stock records / Import / Access control"
          title="IMPORT INVENTORY"
          description="Only holder accounts can upload and review inventory imports."
        />
        <AccessDenied copy="Engineer and administrator accounts cannot upload inventory files or review holder import batches. Holder accounts upload only for their own linked holder." />
      </div>
    );
  }

  if (!user.holderId || !user.holder) {
    return (
      <div>
        <PageHead
          eyebrow="Stock records / Import / Account linking"
          title="IMPORT INVENTORY"
          description="This holder account is not linked to a holder."
        />
        <AccessDenied copy="Ask an administrator to link this account to its holder before importing inventory." />
      </div>
    );
  }

  let initialBatches: ImportBatchSummaryDto[] = [];
  let initialError: string | null = null;
  try {
    const history = await listHolderImportBatches(getDb(), user.holderId);
    initialBatches = history.items;
  } catch {
    initialError = "The import history could not be loaded.";
  }

  return (
    <div>
      <PageHead
        eyebrow="Stock records / Spreadsheet import / AI extraction + human review"
        title="IMPORT INVENTORY"
        description="Upload an Excel or CSV stock list for your holder. The server keeps the raw cells and row numbers, Groq extracts structured fields, validation flags gaps and uncertainty, and you decide what becomes inventory. Nothing is published automatically."
        actions={
          <>
            <Link href="/inventory/import" className={btn.outline}>
              Import history
            </Link>
            <Link href="/inventory" className={btn.dark}>
              Inventory
            </Link>
          </>
        }
        meta={[
          { label: "Holder", value: `${user.holder.code} · ${user.holder.name}` },
          { label: "Formats", value: ".xlsx · .csv" },
          { label: "Uploaded by", value: user.name },
          { label: "Status", value: user.holder.active ? "Holder active" : "Holder inactive" },
        ]}
      />

      {initialError ? (
        <div className="mb-4">
          <EmptyState
            title="Import history unavailable"
            copy={`${initialError} You can still try an upload below; nothing is shown as demo data.`}
            action={
              <Link href="/inventory/import" className={`${btn.dark} px-3 py-1.5`}>
                Try again
              </Link>
            }
          />
        </div>
      ) : null}

      <InventoryImportWorkspace
        initialBatches={initialBatches}
        initialError={initialError}
      />
    </div>
  );
}
