import Link from "next/link";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { inventorySnapshot } from "@/lib/spareaid-data";

export function InventorySnapshot({ className = "" }: { className?: string }) {
  return (
    <Panel
      className={className}
      title="Inventory snapshot"
      meta="Your records only"
      bodyClassName="p-0"
      action={
        <Link
          href="/inventory"
          className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-label text-charcoal/55 transition-colors hover:text-charcoal"
        >
          Inventory
          <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
        </Link>
      }
    >
      <dl className="grid grid-cols-3 divide-x divide-charcoal/10 border-b border-charcoal/10">
        {[
          { label: "Total records", value: inventorySnapshot.totalRecords },
          { label: "Need a check", value: inventorySnapshot.needsCheck, alert: true },
          { label: "Updated today", value: inventorySnapshot.updatedToday },
        ].map((item) => (
          <div key={item.label} className="px-3 py-4 sm:px-4">
            <dt className="font-mono text-[8px] uppercase leading-tight tracking-label text-charcoal/45">
              {item.label}
            </dt>
            <dd
              className={`mt-2 font-display text-3xl leading-none tracking-tightest ${
                item.alert ? "text-safety-deep" : "text-charcoal"
              }`}
            >
              {String(item.value).padStart(2, "0")}
            </dd>
          </div>
        ))}
      </dl>

      <p className="border-b border-charcoal/10 px-4 py-2 font-mono text-[8px] uppercase tracking-label text-charcoal/40 sm:px-5">
        Recently updated
      </p>
      <ul className="divide-y divide-charcoal/10">
        {inventorySnapshot.recent.map((record) => (
          <li key={record.id} className="px-4 py-3 sm:px-5">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-mono text-[11px] uppercase tracking-label text-charcoal">
                {record.designation}
              </p>
              <p className="whitespace-nowrap font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                {record.quantity} pcs
              </p>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-3">
              <p className="truncate font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                {record.manufacturer} · bin {record.bin}
              </p>
              <p className="whitespace-nowrap font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                {record.updatedAt}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <div className="flex items-center gap-2 border-t border-charcoal/15 px-4 py-2.5 sm:px-5">
        <TriangleAlert aria-hidden="true" className="h-3 w-3 text-safety-ink" />
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/50">
          {inventorySnapshot.needsCheck} records need a physical check
        </p>
      </div>
    </Panel>
  );
}
