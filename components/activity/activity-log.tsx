"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  CalendarClock,
  CircleSlash,
  FilePlus2,
  PackageX,
  TimerOff,
} from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import { demoActivity, type ActivityEvent, type ActivityKind } from "@/lib/spareaid-data";

type FilterId = "all" | "verification" | "reservations" | "requests";

const kindMeta: Record<
  ActivityKind,
  { icon: typeof BadgeCheck; label: string; tone: PillTone; group: FilterId }
> = {
  confirmed: { icon: BadgeCheck, label: "Confirmed", tone: "positive", group: "verification" },
  mismatch: { icon: CircleSlash, label: "Mismatch", tone: "negative", group: "verification" },
  unavailable: { icon: PackageX, label: "Unavailable", tone: "neutral", group: "verification" },
  timeout: { icon: TimerOff, label: "Timed out", tone: "muted", group: "verification" },
  reservation: { icon: CalendarClock, label: "Reservation", tone: "solid", group: "reservations" },
  request: { icon: FilePlus2, label: "Request", tone: "pending", group: "requests" },
};

const filters: { id: FilterId; label: string }[] = [
  { id: "all", label: "All events" },
  { id: "verification", label: "Verification" },
  { id: "reservations", label: "Reservations" },
  { id: "requests", label: "Requests" },
];

export function ActivityLog() {
  const [filter, setFilter] = useState<FilterId>("all");

  const events = useMemo(
    () =>
      filter === "all"
        ? demoActivity
        : demoActivity.filter((event) => kindMeta[event.kind].group === filter),
    [filter],
  );

  const grouped = useMemo(() => {
    const groups = new Map<string, ActivityEvent[]>();
    for (const event of events) {
      const list = groups.get(event.day) ?? [];
      list.push(event);
      groups.set(event.day, list);
    }
    return Array.from(groups.entries());
  }, [events]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5 border border-charcoal/15 bg-white px-3 py-2.5">
        <span className="mr-1 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
          Show
        </span>
        {filters.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              aria-pressed={active}
              className={`border px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-label transition-colors ${
                active
                  ? "border-charcoal bg-charcoal text-ivory"
                  : "border-charcoal/20 bg-white text-charcoal/55 hover:border-charcoal/50 hover:text-charcoal"
              }`}
            >
              {item.label}
            </button>
          );
        })}
        <span className="ml-auto font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          {events.length} events · newest first
        </span>
      </div>

      {grouped.length === 0 ? (
        <div className="mt-3">
          <EmptyState
            title="No events in this group"
            copy="Choose another filter to see the demo activity record."
          />
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          {grouped.map(([day, items]) => (
            <section key={day} aria-labelledby={`day-${day.replace(/\s/g, "-")}`}>
              <h2
                id={`day-${day.replace(/\s/g, "-")}`}
                className="flex items-baseline justify-between gap-3 border-b border-charcoal/20 pb-2"
              >
                <span className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                  {day}
                </span>
                <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                  {items.length} event{items.length === 1 ? "" : "s"}
                </span>
              </h2>

              <ol className="mt-1">
                {items.map((event) => {
                  const meta = kindMeta[event.kind];
                  const Icon = meta.icon;
                  return (
                    <li
                      key={event.id}
                      className="grid grid-cols-[64px_1fr] gap-3 border-b border-charcoal/10 py-3 sm:grid-cols-[88px_1fr] sm:gap-5"
                    >
                      <div className="pt-0.5">
                        <p className="font-mono text-[10px] tabular-nums tracking-label text-charcoal">
                          {event.at}
                        </p>
                        <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {event.requestId}
                        </p>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-start gap-2.5">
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
                          <div className="min-w-0">
                            <p className="text-[12px] leading-snug text-charcoal">
                              {event.title}
                            </p>
                            <p className="mt-1 text-[11px] leading-relaxed text-charcoal/55">
                              {event.detail}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                              <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                                Holder {event.holder}
                              </span>
                              <Link
                                href={`/requests/${event.requestId}/matches`}
                                className="font-mono text-[8px] uppercase tracking-label text-charcoal/50 underline decoration-charcoal/20 underline-offset-4 hover:text-charcoal"
                              >
                                Open request
                              </Link>
                            </div>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
