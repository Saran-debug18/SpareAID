import Link from "next/link";
import {
  BadgeCheck,
  CircleSlash,
  Clock3,
  PackageX,
  TimerOff,
} from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import type { DashboardVerificationItem } from "~/lib/console/queries";

function statusMeta(status: string): {
  icon: typeof BadgeCheck;
  label: string;
  tone: PillTone;
} {
  switch (status) {
    case "CONFIRMED":
      return { icon: BadgeCheck, label: "Confirmed", tone: "positive" };
    case "PARTIALLY_AVAILABLE":
      return { icon: BadgeCheck, label: "Partial", tone: "positive" };
    case "REJECTED":
      return { icon: CircleSlash, label: "Mismatch", tone: "negative" };
    case "UNAVAILABLE":
      return { icon: PackageX, label: "Unavailable", tone: "neutral" };
    case "NEEDS_CLARIFICATION":
      return { icon: CircleSlash, label: "Needs clarification", tone: "neutral" };
    case "TIMED_OUT":
      return { icon: TimerOff, label: "Timed out", tone: "muted" };
    case "CANCELLED":
      return { icon: TimerOff, label: "Cancelled", tone: "muted" };
    default:
      return { icon: Clock3, label: "Pending", tone: "pending" };
  }
}

function shortTimestamp(iso: string): string {
  return `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")}Z`;
}

export function VerificationFeed({
  items,
  className = "",
}: {
  items: DashboardVerificationItem[];
  className?: string;
}) {
  return (
    <Panel
      className={className}
      title="Recent verification activity"
      meta="Live PostgreSQL · Telegram not connected"
      bodyClassName="p-0"
      action={
        <Link
          href="/verification"
          className="font-mono text-[9px] uppercase tracking-label text-charcoal/55 transition-colors hover:text-charcoal"
        >
          Queue →
        </Link>
      }
    >
      {items.length === 0 ? (
        <p className="px-4 py-6 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45 sm:px-5">
          No verification requests recorded yet. Telegram physical checks are not
          live in this environment.
        </p>
      ) : (
        <ol className="divide-y divide-charcoal/10">
          {items.map((event) => {
            const meta = statusMeta(event.status);
            const Icon = meta.icon;
            return (
              <li key={event.id} className="px-4 py-3.5 sm:px-5">
                <div className="flex items-start gap-3">
                  <Icon
                    aria-hidden="true"
                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                      meta.tone === "positive"
                        ? "text-safety-ink"
                        : meta.tone === "negative"
                          ? "text-charcoal"
                          : "text-charcoal/40"
                    }`}
                    strokeWidth={1.75}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <p className="text-[12px] leading-snug text-charcoal">
                        {event.reference} · {event.designation}
                      </p>
                      <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                        {shortTimestamp(event.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-charcoal/55">
                      Requested {event.requestedQuantity} pcs
                      {event.confirmedQuantity !== null
                        ? ` · holder reported ${event.confirmedQuantity} pcs`
                        : " · awaiting holder response"}
                      {event.responseSource ? ` via ${event.responseSource}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                      <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                        {event.requestReference} · {event.holderCode}
                      </span>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p className="border-t border-charcoal/15 px-4 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35 sm:px-5">
        Live verification records from PostgreSQL. Telegram bot delivery is not connected.
      </p>
    </Panel>
  );
}
