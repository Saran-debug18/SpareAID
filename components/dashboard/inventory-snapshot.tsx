import Link from "next/link";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { Panel } from "@/components/app/panel";
import type { DashboardInventorySnapshot } from "~/lib/console/queries";

function shortDate(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

export function InventorySnapshot({
  snapshot,
  userRole,
  className = "",
}: {
  snapshot: DashboardInventorySnapshot;
  userRole: string;
  className?: string;
}) {
  if (snapshot.mode === "aggregate") {
    return (
      <Panel
        className={className}
        title="Network stock summary"
        meta="Aggregate counts only · use matching to discover parts"
        bodyClassName="p-0"
        action={
          <Link
            href="/requests/new"
            className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-label text-charcoal/55 transition-colors hover:text-charcoal"
          >
            Find a spare
            <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
          </Link>
        }
      >
        <dl className="grid grid-cols-2 divide-x divide-y divide-charcoal/10">
          {[
            { label: "Active holders", value: snapshot.activeHolders },
            { label: "Active stock items", value: snapshot.totalActiveRecords },
            { label: "Items with stock > 0", value: snapshot.availableRecords },
            {
              label: "Physically verified",
              value: snapshot.physicallyVerifiedCount,
              alert: snapshot.physicallyVerifiedCount === 0,
            },
          ].map((item) => (
            <div key={item.label} className="px-4 py-4">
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

        <div className="border-t border-charcoal/15 px-4 py-3 sm:px-5">
          <p className="text-[11px] leading-relaxed text-charcoal/60">
            Holder inventory records are private to each holder. Create or open a spare
            request to classify eligible stock through MA-1.2.
          </p>
        </div>
      </Panel>
    );
  }

  return (
    <Panel
      className={className}
      title="Inventory snapshot"
      meta={userRole === "HOLDER" ? "Your holder records only" : "Active holder stock"}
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
          { label: "Total records", value: snapshot.totalRecords },
          { label: "Need a check", value: snapshot.needsCheck, alert: snapshot.needsCheck > 0 },
          { label: "Verified qty", value: snapshot.physicallyVerifiedCount },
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
        Recently updated ({snapshot.updatedToday} today)
      </p>

      {snapshot.recent.length === 0 ? (
        <p className="px-4 py-5 font-mono text-[9px] uppercase tracking-label text-charcoal/45 sm:px-5">
          No inventory records yet. Add or import stock under Inventory.
        </p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {snapshot.recent.map((record) => (
            <li key={record.id} className="px-4 py-3 sm:px-5">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-mono text-[11px] uppercase tracking-label text-charcoal">
                  {record.designation}
                </p>
                <p className="whitespace-nowrap font-mono text-[9px] uppercase tracking-label text-charcoal/55">
                  {record.remainingReservableQuantity} avail · {record.reservedQuantity} rsv
                </p>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-3">
                <p className="truncate font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                  {record.manufacturer}
                  {record.binLocation ? ` · bin ${record.binLocation}` : ""}
                  {" · "}
                  {record.physicallyVerifiedQuantity !== null
                    ? `verified ${record.physicallyVerifiedQuantity}`
                    : `reported ${record.reportedQuantity} (unverified)`}
                </p>
                <p className="whitespace-nowrap font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                  {shortDate(record.updatedAt)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2 border-t border-charcoal/15 px-4 py-2.5 sm:px-5">
        <TriangleAlert aria-hidden="true" className="h-3 w-3 text-safety-ink" />
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/50">
          {snapshot.needsCheck} record{snapshot.needsCheck === 1 ? "" : "s"} need a physical check
        </p>
      </div>
    </Panel>
  );
}
