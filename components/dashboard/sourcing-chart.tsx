import { Panel } from "@/components/app/panel";
import { sourcingActivity } from "@/lib/spareaid-data";

export function SourcingChart({ className = "" }: { className?: string }) {
  const { days, totals } = sourcingActivity;
  const max = Math.max(...days.map((day) => day.requests));

  return (
    <Panel
      className={className}
      title="Sourcing activity"
      meta="Last 14 days · demo log"
      bodyClassName="p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {[
            { label: "Requests opened", value: String(totals.requests) },
            { label: "Confirmations", value: String(totals.confirmations) },
            { label: "Median answer", value: totals.medianAnswer },
          ].map((item) => (
            <div key={item.label}>
              <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                {item.label}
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
              Requests
            </span>
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-2.5 w-2.5 bg-safety" />
            <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/55">
              Confirmations
            </span>
          </li>
        </ul>
      </div>

      <figure className="mt-6">
        <figcaption className="sr-only">
          Requests opened and holder confirmations for each day in the last 14 days of
          demo data.
        </figcaption>

        <div className="flex h-32 items-end gap-1 border-b border-charcoal/20 sm:h-40 sm:gap-2">
          {days.map((day) => (
            <div key={day.day} className="flex h-full flex-1 items-end gap-[3px]">
              <div
                className="w-1/2 bg-charcoal/85"
                style={{ height: `${(day.requests / max) * 100}%` }}
                title={`${day.day}: ${day.requests} requests`}
              >
                <span className="sr-only">
                  {day.day}: {day.requests} requests
                </span>
              </div>
              <div
                className="w-1/2 bg-safety"
                style={{ height: `${(day.confirmations / max) * 100}%` }}
                title={`${day.day}: ${day.confirmations} confirmations`}
              >
                <span className="sr-only">
                  {day.day}: {day.confirmations} confirmations
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-2 flex gap-1 sm:gap-2">
          {days.map((day, index) => (
            <div
              key={day.day}
              className={`flex-1 text-center font-mono text-[8px] uppercase tracking-label ${
                index === days.length - 1 ? "text-charcoal" : "text-charcoal/35"
              } ${index % 2 === 0 ? "" : "hidden sm:block"}`}
            >
              {day.day.split(" ")[0]}
            </div>
          ))}
        </div>
      </figure>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 pt-3">
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
          Counted from demo request events · not an availability metric
        </p>
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
          Today · 13 Dec
        </p>
      </div>
    </Panel>
  );
}
