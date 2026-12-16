import type { MetricCardItem } from "~/lib/console/queries";

export function MetricStrip({ metrics }: { metrics: MetricCardItem[] }) {
  return (
    <dl className="grid grid-cols-2 gap-px border border-charcoal/15 bg-charcoal/15 lg:grid-cols-4">
      {metrics.map((metric, index) => {
        const accent = metric.accent ?? index === 0;
        return (
          <div
            key={metric.label}
            className={`flex flex-col justify-between p-4 sm:p-5 ${
              accent ? "bg-charcoal text-ivory" : "bg-white text-charcoal"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <dt
                className={`font-mono text-[9px] uppercase leading-tight tracking-label ${
                  accent ? "text-steel" : "text-charcoal/50"
                }`}
              >
                {metric.label}
              </dt>
              <span
                aria-hidden="true"
                className={`mt-0.5 h-1.5 w-1.5 shrink-0 ${
                  accent ? "bg-safety" : "bg-charcoal/20"
                }`}
              />
            </div>
            <dd>
              <span
                className={`mt-4 block font-display text-4xl leading-none tracking-tightest sm:text-5xl ${
                  accent ? "text-safety" : "text-charcoal"
                }`}
              >
                {metric.value}
              </span>
              <span
                className={`mt-3 block text-[11px] leading-snug ${
                  accent ? "text-ivory/70" : "text-charcoal/55"
                }`}
              >
                {metric.meta}
              </span>
              <span
                className={`mt-2 block border-t pt-2 font-mono text-[8px] uppercase tracking-label ${
                  accent
                    ? "border-white/15 text-steel"
                    : "border-charcoal/10 text-charcoal/40"
                }`}
              >
                {metric.trend}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
