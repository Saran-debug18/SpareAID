import Image from "next/image";
import { Reveal } from "@/components/reveal";

function InputDiagram() {
  return (
    <svg viewBox="0 0 200 96" aria-hidden="true" className="h-full w-full" fill="none">
      <g stroke="#A8A69F" strokeWidth="1">
        <rect x="8" y="14" width="184" height="68" />
        <path d="M8 30h184M8 46h184M8 62h184" />
        <path d="M72 14v68M132 14v68" />
      </g>
      <g fill="#F26A21">
        <rect x="14" y="36" width="48" height="4" opacity="0.9" />
        <rect x="14" y="52" width="38" height="4" opacity="0.9" />
        <rect x="78" y="20" width="44" height="4" opacity="0.45" />
        <rect x="78" y="36" width="30" height="4" opacity="0.45" />
      </g>
      <g stroke="#F26A21" strokeWidth="1.2">
        <path d="M10 8h18M10 8v14" />
        <path d="M190 88h-18M190 88V74" />
      </g>
      <text x="142" y="35" fill="#A8A69F" fontSize="6.5" fontFamily="monospace" letterSpacing="1">
        EXTRACT
      </text>
    </svg>
  );
}

function MatchDiagram() {
  return (
    <svg viewBox="0 0 200 96" aria-hidden="true" className="h-full w-full" fill="none">
      <rect x="6" y="38" width="34" height="20" stroke="#F3F0E8" strokeWidth="1" />
      <path d="M40 48h22" stroke="#A8A69F" strokeWidth="1" />
      <path d="M62 48h10v-30h14M62 48h24M62 48h10v30h14" stroke="#A8A69F" strokeWidth="1" />
      <rect x="86" y="10" width="34" height="16" stroke="#F26A21" strokeWidth="1.4" />
      <rect x="86" y="40" width="34" height="16" stroke="#F3F0E8" strokeWidth="1.2" strokeDasharray="4 3" />
      <rect x="86" y="70" width="34" height="16" stroke="#A8A69F" strokeWidth="1.2" strokeDasharray="1 4" />
      <g fill="#F26A21">
        <rect x="92" y="16" width="18" height="3" />
      </g>
      <g fill="#F3F0E8">
        <rect x="92" y="46" width="14" height="3" opacity="0.8" />
      </g>
      <g fill="#A8A69F">
        <rect x="92" y="76" width="10" height="3" />
      </g>
      <text x="130" y="21" fill="#F26A21" fontSize="6.5" fontFamily="monospace" letterSpacing="1">
        EXACT
      </text>
      <text x="130" y="51" fill="#F3F0E8" fontSize="6.5" fontFamily="monospace" letterSpacing="1">
        CITED
      </text>
      <text x="130" y="81" fill="#A8A69F" fontSize="6.5" fontFamily="monospace" letterSpacing="1">
        CHECK
      </text>
    </svg>
  );
}

function VerifyDiagram() {
  return (
    <svg viewBox="0 0 200 96" aria-hidden="true" className="h-full w-full" fill="none">
      <rect x="6" y="8" width="118" height="26" stroke="#A8A69F" strokeWidth="1" />
      <path d="M16 18h80M16 25h54" stroke="#A8A69F" strokeWidth="1" />
      <rect x="64" y="48" width="130" height="40" stroke="#F3F0E8" strokeWidth="1" />
      <path d="M76 64l5 5 10-11" stroke="#F26A21" strokeWidth="1.6" />
      <text x="100" y="68" fill="#F26A21" fontSize="6.5" fontFamily="monospace" letterSpacing="1">
        CONFIRMED
      </text>
      <path d="M76 78h100" stroke="#A8A69F" strokeWidth="1" />
    </svg>
  );
}

function ReserveDiagram() {
  return (
    <svg viewBox="0 0 200 96" aria-hidden="true" className="h-full w-full" fill="none">
      <g stroke="#A8A69F" strokeWidth="1">
        <rect x="10" y="10" width="180" height="76" />
        <path d="M10 30h180M10 48h180M10 66h180M55 10v76M100 10v76M145 10v76" />
      </g>
      <rect x="55" y="48" width="45" height="18" fill="#F26A21" />
      <g stroke="#171717" strokeWidth="1.4">
        <path d="M70 57l5 5 9-9" />
      </g>
      <text x="112" y="61" fill="#F3F0E8" fontSize="6.5" fontFamily="monospace" letterSpacing="1">
        HELD
      </text>
    </svg>
  );
}

const steps = [
  {
    id: "01",
    label: "Input",
    title: "Describe the part.",
    copy: "Paste a designation, enter the technical details, or upload the inventory spreadsheet you already have.",
    note: "Free text · Part number · CSV / XLSX",
    diagram: <InputDiagram />,
  },
  {
    id: "02",
    label: "Match",
    title: "Rules narrow the field.",
    copy: "Deterministic matching separates exact matches, cited cross-references and qualified alternatives.",
    note: "Envelope · Clearance · Sealing · Source",
    diagram: <MatchDiagram />,
  },
  {
    id: "03",
    label: "Verify",
    title: "A holder checks the shelf.",
    copy: "Nearby holders receive a request to confirm the part, the quantity and the condition in their hands.",
    note: "Designation · Quantity · Condition · Time",
    diagram: <VerifyDiagram />,
  },
  {
    id: "04",
    label: "Reserve",
    title: "Hold what is confirmed.",
    copy: "The engineer selects a sourcing option and reserves the available stock before it disappears again.",
    note: "Reserve · Collect · Or ship",
    diagram: <ReserveDiagram />,
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="bg-charcoal text-ivory">
      <div className="shell flex items-center justify-between gap-4 border-b border-white/15 py-3">
        <span className="font-mono text-[10px] uppercase tracking-label text-steel">
          03 / Process
        </span>
        <span className="font-mono text-[10px] uppercase tracking-label text-steel">
          Four gates · One confirmed source
        </span>
      </div>

      <div className="shell py-16 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-12">
          <Reveal className="lg:col-span-8">
            <h2 className="display text-[11vw] leading-[0.84] sm:text-[8.4vw] lg:text-[5.8vw] xl:text-[5.5rem]">
              From missing part
              <br />
              to <span className="text-safety">confirmed source.</span>
            </h2>
          </Reveal>
          <Reveal delay={110} className="lg:col-span-4 lg:pt-3">
            <p className="max-w-sm border-l border-white/20 pl-5 text-[15px] leading-relaxed text-steel">
              Each step removes a reason for doubt. Nothing reaches the engineer as a
              silent assumption.
            </p>
          </Reveal>
        </div>

        <ol className="mt-14 grid border-t border-white/15 sm:grid-cols-2 lg:mt-20 xl:grid-cols-4">
          {steps.map((step, index) => (
            <li
              key={step.id}
              className="border-white/15 border-b xl:border-b-0 [&:nth-child(odd)]:sm:border-r xl:[&:nth-child(odd)]:border-r xl:border-r xl:last:border-r-0"
            >
              <Reveal delay={index * 80} className="flex h-full flex-col">
                <div className="flex h-full flex-col p-6 sm:p-7">
                  <div className="flex items-start justify-between">
                    <span className="font-display text-5xl leading-none text-steel/40">
                      {step.id}
                    </span>
                    <span className="border border-white/20 px-2 py-1 font-mono text-[9px] uppercase tracking-label text-steel">
                      {step.label}
                    </span>
                  </div>

                  <h3 className="mt-8 font-display text-2xl uppercase leading-none tracking-wide">
                    {step.title}
                  </h3>
                  <p className="mt-3 text-[13px] leading-relaxed text-steel">{step.copy}</p>

                  <div className="mt-auto pt-8">
                    <div className="h-28 w-full border-t border-white/15 pt-4">
                      {step.diagram}
                    </div>
                    <p className="mt-3 font-mono text-[9px] uppercase tracking-label text-steel/70">
                      {step.note}
                    </p>
                  </div>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>

      <div className="relative h-[240px] w-full overflow-hidden sm:h-[320px] lg:h-[400px]">
        <Image
          src="/images/parts-aisle.jpg"
          alt="A long industrial spare-parts aisle with steel shelving, labelled bins and an orange safety stripe on the concrete floor."
          fill
          sizes="100vw"
          className="object-cover"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-charcoal/35" />
        <div className="absolute inset-0">
          <div className="shell flex h-full items-end justify-between pb-5">
            <p className="font-mono text-[10px] uppercase tracking-label text-ivory">
              Physical inventory / every shelf is a claim
            </p>
            <p className="hidden font-mono text-[10px] uppercase tracking-label text-ivory/80 sm:block">
              Fig. 03 — Holder stock
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
