import { Panel } from "@/components/app/panel";
import type { DashboardChartData } from "~/lib/console/queries";

export function SourcingChart({
  data,
  className = "",
}: {
  data: DashboardChartData;
  className?: string;
}) {
  const max = Math.max(
    1,
    ...data.days.map((day) => Math.max(day.primary, day.secondary)),
  );
  const hasActivity = data.primaryTotal > 0 || data.secondaryTotal > 0;

  return (
    <Panel
      className={className}
      title={data.title}
      meta={data.meta}
      bodyClassName="p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {[
            { label: data.primaryLabel, value: String(data.primaryTotal) },
            { label: data.secondaryLabel, value: String(data.secondaryTotal) },
          ].map((item) => (
            <div key={item.label}>
              <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                {item.label} (14d)
              </dt>
              <dd className="mt-1 font-display text-2xl leading-none tracking-tightest text-charcoal">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>

        <ul className="flex flex-wrap items-center gap-4">
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 bg-charcoal" />
            <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/55">
              {data.primaryLabel}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 bg-safety" />
            <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/55">
              {data.secondaryLabel}
            </span>
          </li>
        </ul>
      </div>

      {!hasActivity ? (
        <p className="mt-6 border border-dashed border-charcoal/20 bg-ivory/40 px-4 py-8 text-center font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          No {data.primaryLabel.toLowerCase()} or {data.secondaryLabel.toLowerCase()} recorded in the last 14 days.
        </p>
      ) : (
        <figure className="mt-6">
          <figcaption className="sr-only">
            {data.primaryLabel} and {data.secondaryLabel} over the last 14 UTC days.
          </figcaption>

          <div className="flex h-32 items-end gap-1 border-b border-charcoal/20 sm:h-40 sm:gap-2">
            {data.days.map((day) => (
              <div key={day.key} className="flex h-full flex-1 items-end gap-[3px]">
                <div
                  className="w-1/2 bg-charcoal/85"
                  style={{
                    height: day.primary > 0 ? `${Math.max(6, (day.primary / max) * 100)}%` : "0%",
                  }}
                  title={`${day.day}: ${day.primary} ${data.primaryLabel.toLowerCase()}`}
                >
                  <span className="sr-only">
                    {day.day}: {day.primary} {data.primaryLabel.toLowerCase()}
                  </span>
                </div>
                <div
                  className="w-1/2 bg-safety"
                  style={{
                    height: day.secondary > 0 ? `${Math.max(6, (day.secondary / max) * 100)}%` : "0%",
                  }}
                  title={`${day.day}: ${day.secondary} ${data.secondaryLabel.toLowerCase()}`}
                >
                  <span className="sr-only">
                    {day.day}: {day.secondary} {data.secondaryLabel.toLowerCase()}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-2 flex gap-1 sm:gap-2">
            {data.days.map((day, index) => (
              <div
                key={day.key}
                className={`flex-1 text-center font-mono text-[8px] uppercase tracking-label ${
                  index === data.days.length - 1 ? "text-charcoal" : "text-charcoal/35"
                } ${index % 2 === 0 ? "" : "hidden sm:block"}`}
              >
                {day.day.split(" ")[0]}
              </div>
            ))}
          </div>
        </figure>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 pt-3">
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
          {data.footnote}
        </p>
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
          {data.windowLabel} (UTC)
        </p>
      </div>
    </Panel>
  );
}
