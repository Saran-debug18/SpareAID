import Link from "next/link";
import {
  BadgeCheck,
  CircleSlash,
  PackageX,
  Plus,
  TimerOff,
} from "lucide-react";
import { Panel } from "@/components/app/panel";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import { demoActivity, type ActivityKind } from "@/lib/spareaid-data";

const kindMeta: Record<
  ActivityKind,
  { icon: typeof BadgeCheck; label: string; tone: PillTone }
> = {
  confirmed: { icon: BadgeCheck, label: "Confirmed", tone: "positive" },
  mismatch: { icon: CircleSlash, label: "Mismatch", tone: "negative" },
  unavailable: { icon: PackageX, label: "Unavailable", tone: "neutral" },
  timeout: { icon: TimerOff, label: "Timed out", tone: "muted" },
  reservation: { icon: Plus, label: "Reservation", tone: "neutral" },
  request: { icon: Plus, label: "Request", tone: "pending" },
};

export function VerificationFeed({ className = "" }: { className?: string }) {
  const events = demoActivity.filter((event) =>
    ["confirmed", "mismatch", "unavailable", "timeout", "request"].includes(event.kind),
  );

  return (
    <Panel
      className={className}
      title="Recent verification activity"
      meta="Physical checks · demo responses"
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
      <ol className="divide-y divide-charcoal/10">
        {events.slice(0, 5).map((event) => {
          const meta = kindMeta[event.kind];
          const Icon = meta.icon;
          return (
            <li key={event.id} className="px-4 py-3.5 sm:px-5">
              <div className="flex items-start gap-3">
                <Icon
                  aria-hidden="true"
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    event.kind === "confirmed"
                      ? "text-safety-ink"
                      : event.kind === "mismatch"
                        ? "text-charcoal"
                        : "text-charcoal/40"
                  }`}
                  strokeWidth={1.75}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="text-[12px] leading-snug text-charcoal">
                      {event.title}
                    </p>
                    <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                      {event.at}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-charcoal/55">
                    {event.detail}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                    <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                      {event.requestId} · {event.holder}
                    </span>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="border-t border-charcoal/15 px-4 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35 sm:px-5">
        Simulated demo responses. No messaging channel is connected.
      </p>
    </Panel>
  );
}
