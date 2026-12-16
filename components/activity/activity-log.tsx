"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Boxes,
  CalendarClock,
  FilePlus2,
  RefreshCw,
} from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import type { ActivityGroup, ActivityItemDto } from "~/lib/console/queries";

const groupMeta: Record<
  Exclude<ActivityGroup, "all">,
  { icon: typeof BadgeCheck; label: string; tone: PillTone }
> = {
  verification: { icon: BadgeCheck, label: "Verification", tone: "positive" },
  reservations: { icon: CalendarClock, label: "Reservation", tone: "solid" },
  requests: { icon: FilePlus2, label: "Request", tone: "pending" },
  inventory: { icon: Boxes, label: "Inventory", tone: "neutral" },
};

const filters: { id: ActivityGroup; label: string }[] = [
  { id: "all", label: "All events" },
  { id: "reservations", label: "Reservations" },
  { id: "verification", label: "Verification" },
  { id: "requests", label: "Requests" },
  { id: "inventory", label: "Inventory" },
];

function utcDayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function utcTimeLabel(iso: string): string {
  return `${new Date(iso).toISOString().slice(11, 16)}Z`;
}

export function ActivityLog({
  initialItems,
  initialTotal,
  loadError,
  userRole,
}: {
  initialItems: ActivityItemDto[];
  initialTotal: number;
  loadError: string | null;
  userRole: string;
}) {
  const [group, setGroup] = useState<ActivityGroup>("all");
  const [items, setItems] = useState<ActivityItemDto[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(loadError);
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (targetGroup: ActivityGroup) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: "1",
        pageSize: "50",
        group: targetGroup,
      });
      const response = await fetch(`/api/activity?${params.toString()}`, {
        cache: "no-store",
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      const body = await response.json().catch(() => null);
      if (seq !== requestSeqRef.current) return;
      if (!response.ok || !body || body.data === null) {
        setError(body?.error?.message ?? "Activity log could not be loaded.");
        return;
      }
      setItems(body.data as ActivityItemDto[]);
      setTotal(Number(body.meta?.total ?? body.data.length));
      setError(null);
    } catch (caught) {
      if (
        controller.signal.aborted ||
        (caught instanceof DOMException && caught.name === "AbortError") ||
        seq !== requestSeqRef.current
      ) {
        return;
      }
      setError("The activity API could not be reached.");
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (group === "all") {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestSeqRef.current += 1;
      setItems(initialItems);
      setTotal(initialTotal);
      setError(loadError);
      setLoading(false);
      return;
    }
    void load(group);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [group, initialItems, initialTotal, load, loadError]);

  const grouped = useMemo(() => {
    const groups = new Map<string, ActivityItemDto[]>();
    for (const event of items) {
      const day = utcDayLabel(event.createdAt);
      const list = groups.get(day) ?? [];
      list.push(event);
      groups.set(day, list);
    }
    return Array.from(groups.entries());
  }, [items]);

  const canOpenRequestLink = userRole !== "HOLDER";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5 border border-charcoal/15 bg-white px-3 py-2.5">
        <span className="mr-1 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
          Show
        </span>
        {filters.map((item) => {
          const active = group === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setGroup(item.id)}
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
        <span className="ml-auto flex items-center gap-3">
          <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
            {loading ? "Loading…" : `${items.length} of ${total} events · newest first`}
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void load(group)}
            className="inline-flex items-center gap-1.5 border border-charcoal/20 px-2 py-1 font-mono text-[8px] uppercase tracking-label text-charcoal/60 hover:border-charcoal hover:text-charcoal disabled:opacity-40"
          >
            <RefreshCw aria-hidden="true" className="h-2.5 w-2.5" />
            Refresh
          </button>
        </span>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 border border-safety-ink/40 bg-safety/[0.06] px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-safety-ink"
        >
          {error}
        </p>
      ) : null}

      {grouped.length === 0 && !loading ? (
        <div className="mt-3">
          <EmptyState
            title="No audit events yet"
            copy={
              group === "all"
                ? "Actions you take—such as creating requests, reserving stock, cancelling holds, or editing inventory—appear here chronologically."
                : "No events match this filter yet. Choose All events or perform an action in this category."
            }
          />
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          {grouped.map(([day, dayItems]) => (
            <section key={day} aria-labelledby={`day-${day.replace(/\s/g, "-")}`}>
              <h2
                id={`day-${day.replace(/\s/g, "-")}`}
                className="flex items-baseline justify-between gap-3 border-b border-charcoal/20 pb-2"
              >
                <span className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                  {day} (UTC)
                </span>
                <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                  {dayItems.length} event{dayItems.length === 1 ? "" : "s"}
                </span>
              </h2>

              <ol className="mt-1">
                {dayItems.map((event) => {
                  const meta = groupMeta[event.group];
                  const Icon = meta.icon;
                  return (
                    <li
                      key={event.id}
                      className="grid grid-cols-[64px_1fr] gap-3 border-b border-charcoal/10 py-3 sm:grid-cols-[88px_1fr] sm:gap-5"
                    >
                      <div className="pt-0.5">
                        <p className="font-mono text-[10px] tabular-nums tracking-label text-charcoal">
                          {utcTimeLabel(event.createdAt)}
                        </p>
                        <p className="mt-1 truncate font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                          {event.reference ?? event.requestReference ?? event.entityType}
                        </p>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-start gap-2.5">
                          <Icon
                            aria-hidden="true"
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              event.group === "verification"
                                ? "text-safety-ink"
                                : event.group === "reservations"
                                  ? "text-charcoal"
                                  : "text-charcoal/45"
                            }`}
                            strokeWidth={1.75}
                          />
                          <div className="min-w-0">
                            <p className="text-[12px] leading-snug text-charcoal">
                              {event.summary}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                              <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                                {event.action}
                              </span>
                              {event.holderCode ? (
                                <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                                  Holder {event.holderCode}
                                </span>
                              ) : null}
                              {canOpenRequestLink && event.requestId ? (
                                <Link
                                  href={`/requests/${encodeURIComponent(event.requestId)}/matches`}
                                  className="font-mono text-[8px] uppercase tracking-label text-charcoal/55 underline decoration-charcoal/20 underline-offset-4 hover:text-charcoal"
                                >
                                  Open request
                                </Link>
                              ) : null}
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
