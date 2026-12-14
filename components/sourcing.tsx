import { Reveal } from "@/components/reveal";

type Metric = {
  label: string;
  value: string;
  basis: "Quoted" | "Measured" | "Est.";
  strong?: boolean;
};

type Option = {
  id: string;
  title: string;
  meta: string;
  metrics: Metric[];
  totalCost: number;
  totalTime: string;
};

const options: Option[] = [
  {
    id: "A",
    title: "Nearby holder",
    meta: "12 km · Physical check complete",
    metrics: [
      { label: "Part price", value: "€38", basis: "Quoted" },
      { label: "Holder response", value: "6 min", basis: "Measured" },
      { label: "Transport", value: "45 min · €12", basis: "Est." },
      { label: "Handling", value: "20 min · €6", basis: "Est." },
      { label: "Total cost", value: "€56", basis: "Est.", strong: true },
      { label: "Part in hand", value: "1 h 11 min", basis: "Est.", strong: true },
    ],
    totalCost: 56,
    totalTime: "1 h 11 min",
  },
  {
    id: "B",
    title: "Regional distributor",
    meta: "340 km · Stock listed online",
    metrics: [
      { label: "Part price", value: "€24", basis: "Quoted" },
      { label: "Holder response", value: "3 h 40 min", basis: "Measured" },
      { label: "Transport", value: "1 d 2 h · €34", basis: "Est." },
      { label: "Handling", value: "15 min · €6", basis: "Est." },
      { label: "Total cost", value: "€64", basis: "Est.", strong: true },
      { label: "Part in hand", value: "26 h 55 min", basis: "Est.", strong: true },
    ],
    totalCost: 64,
    totalTime: "26 h 55 min",
  },
];

const basisStyles: Record<Metric["basis"], string> = {
  Quoted: "border-charcoal/25 text-charcoal/60",
  Measured: "border-safety text-safety-ink",
  "Est.": "border-charcoal/15 text-charcoal/45",
};

function Bar({
  label,
  valueA,
  valueB,
  widthA,
  widthB,
  highlight,
}: {
  label: string;
  valueA: string;
  valueB: string;
  widthA: number;
  widthB: number;
  highlight?: boolean;
}) {
  return (
    <div className="border-t border-charcoal/20 py-6">
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
          {label}
        </p>
        <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
          Relative scale
        </p>
      </div>

      <div className="mt-4 space-y-3">
        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 sm:gap-5">
          <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
            A
          </span>
          <div className="h-7 w-full bg-charcoal/5">
            <div
              className={`h-full ${highlight ? "bg-safety" : "bg-charcoal/70"}`}
              style={{ width: `${widthA}%` }}
            />
          </div>
          <span className="w-24 text-right text-sm tabular-nums">{valueA}</span>
        </div>
        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 sm:gap-5">
          <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
            B
          </span>
          <div className="h-7 w-full bg-charcoal/5">
            <div
              className={`h-full ${highlight ? "bg-safety" : "bg-charcoal/70"}`}
              style={{ width: `${widthB}%` }}
            />
          </div>
          <span className="w-24 text-right text-sm tabular-nums">{valueB}</span>
        </div>
      </div>
    </div>
  );
}

export function Sourcing() {
  return (
    <section id="sourcing" className="bg-ivory text-charcoal">
      <div className="shell flex items-center justify-between gap-4 border-b border-charcoal/20 py-3">
        <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
          06 / Sourcing
        </span>
        <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
          Estimates separated from measured values
        </span>
      </div>

      <div className="shell py-16 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-12">
          <Reveal className="lg:col-span-8">
            <h2 className="display text-[10.5vw] leading-[0.84] sm:text-[7.8vw] lg:text-[5.4vw] xl:text-[5.1rem]">
              The cheapest part isn&apos;t
              <br />
              always the <span className="text-safety-deep">cheapest option.</span>
            </h2>
          </Reveal>
          <Reveal delay={110} className="lg:col-span-4 lg:pt-3">
            <p className="border-l border-charcoal/25 pl-5 text-[15px] leading-relaxed text-charcoal/75">
              A lower part price can cost more in waiting. SpareAid shows time and cost
              together, and tells you which numbers were measured and which were modelled.
            </p>
          </Reveal>
        </div>

        <div className="mt-14 grid gap-px border border-charcoal/25 bg-charcoal/25 lg:mt-20 lg:grid-cols-2">
          {options.map((option, index) => (
            <Reveal key={option.id} delay={index * 90} className="bg-ivory">
              <div className="flex h-full flex-col p-6 sm:p-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/50">
                      Option {option.id}
                    </span>
                    <h3 className="mt-2 font-display text-3xl uppercase leading-none tracking-wide sm:text-4xl">
                      {option.title}
                    </h3>
                    <p className="mt-2 font-mono text-[10px] uppercase tracking-label text-charcoal/55">
                      {option.meta}
                    </p>
                  </div>
                  <span className="border border-charcoal/30 px-2 py-1 font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                    Illustrative
                  </span>
                </div>

                <dl className="mt-7 divide-y divide-charcoal/15 border-t border-charcoal/25">
                  {option.metrics.map((metric) => (
                    <div
                      key={metric.label}
                      className={`grid grid-cols-[1fr_auto] items-center gap-3 py-3 ${
                        metric.strong ? "text-charcoal" : ""
                      }`}
                    >
                      <dt
                        className={`font-mono text-[10px] uppercase tracking-label ${
                          metric.strong ? "text-charcoal" : "text-charcoal/60"
                        }`}
                      >
                        {metric.label}
                      </dt>
                      <dd className="flex items-center gap-3 text-right">
                        <span
                          className={`text-sm tabular-nums ${
                            metric.strong ? "font-medium" : ""
                          }`}
                        >
                          {metric.value}
                        </span>
                        <span
                          className={`w-[58px] border px-1 py-0.5 text-center font-mono text-[8px] uppercase tracking-label ${basisStyles[metric.basis]}`}
                        >
                          {metric.basis}
                        </span>
                      </dd>
                    </div>
                  ))}
                </dl>

                <p className="mt-5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                  Basis — Quoted: given by holder. Measured: from request log. Est.:
                  modelled from distance and handling.
                </p>
              </div>
            </Reveal>
          ))}
        </div>

        <div className="mt-12 grid gap-x-12 lg:grid-cols-2">
          <Reveal>
            <Bar
              label="Total sourcing cost / part + transport + handling"
              valueA="€56"
              valueB="€64"
              widthA={(options[0].totalCost / options[1].totalCost) * 100}
              widthB={100}
              highlight
            />
          </Reveal>
          <Reveal delay={80}>
            <Bar
              label="Estimated time until part in hand"
              valueA={options[0].totalTime}
              valueB={options[1].totalTime}
              widthA={4.5}
              widthB={100}
            />
          </Reveal>
        </div>

        <p className="mt-6 border-t border-charcoal/20 pt-4 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/50">
          Illustrative comparison. Estimates are modelled, not measured. Costs and times
          are shown for the workflow only, not quoted for a real part.
        </p>
      </div>
    </section>
  );
}
