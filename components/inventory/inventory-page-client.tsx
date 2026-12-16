"use client";

import { useState } from "react";
import { HolderRegisterForm } from "@/components/inventory/holder-register-form";
import { InventoryBrowser } from "@/components/inventory/inventory-browser";
import type { HolderSummary, InventoryRecord } from "@/components/inventory/types";

export function InventoryPageClient({
  initialItems,
  initialTotal,
  holders,
  loadError,
  canEdit,
  canRegister,
}: {
  initialItems: InventoryRecord[];
  initialTotal: number;
  holders: HolderSummary[];
  loadError: string | null;
  canEdit: boolean;
  canRegister: boolean;
}) {
  const [holderList, setHolderList] = useState(holders);
  const [refreshKey, setRefreshKey] = useState(0);

  async function refreshHolders() {
    try {
      const res = await fetch("/api/holders", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.data) setHolderList(body.data as HolderSummary[]);
    } catch {
      /* keep current list */
    }
    setRefreshKey((k) => k + 1);
  }

  return (
    <div className="space-y-3">
      {canRegister ? (
        <HolderRegisterForm
          holders={holderList}
          adminSession
          onRegistered={() => void refreshHolders()}
        />
      ) : null}
      <InventoryBrowser
        key={refreshKey}
        initialItems={initialItems}
        initialTotal={initialTotal}
        holders={holderList}
        loadError={loadError}
        canEdit={canEdit}
      />
    </div>
  );
}
