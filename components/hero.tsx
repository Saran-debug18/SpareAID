import Image from "next/image";
import { ActionLink } from "@/components/action-link";
import { Reveal } from "@/components/reveal";

const principles = [
  { id: "01", title: "AI reads the mess", copy: "Messy lists become structured part records." },
  { id: "02", title: "Rules decide the match", copy: "Deterministic checks, not a similarity score." },
  { id: "03", title: "Engineers approve", copy: "Alternatives wait for a qualified decision." },
  { id: "04", title: "Holders confirm the shelf", copy: "A person checks the part. Then it is stock." },
];

export function Hero() {
  return (
    <section id="top" className="relative bg-charcoal text-ivory">
      <div className="shell flex flex-wrap items-center justify-between gap-3 border-b border-white/15 py-3">
        <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-label text-steel">
          <span className="h-1.5 w-1.5 bg-safety" aria-hidden="true" />
          Industrial sourcing network
        </span>
        <span className="font-mono text-[10px] uppercase tracking-label text-steel">
          Discover · Match · Verify
        </span>
        <span className="hidden font-mono text-[10px] uppercase tracking-label text-steel sm:block">
          Platform / 001
        </span>
      </div>

      <div className="shell pt-12 lg:pt-16">
        <Reveal>
          <h1 className="display text-[10.8vw] leading-[0.82] sm:text-[9.5vw] lg:text-[10vw] xl:text-[9rem]">
            <span className="block">The right part.</span>
            <span className="block text-safety">Before the line stops.</span>
          </h1>
        </Reveal>
      </div>

      <div className="shell mt-10 border-t border-white/15 lg:mt-14">
        <div className="grid lg:grid-cols-12">
          <div className="order-2 flex flex-col justify-between gap-10 border-white/15 py-10 lg:order-1 lg:col-span-4 lg:border-r lg:py-12 lg:pr-10">
            <Reveal>
              <p className="max-w-sm text-[15px] leading-relaxed text-steel">
                Find nearby industrial spare parts, validate technical compatibility and
                confirm physical availability before making your sourcing decision.
              </p>
            </Reveal>

            <Reveal delay={90} className="space-y-3">
              <ActionLink href="#start">Find a spare</ActionLink>
              <ActionLink href="#how" variant="outline">
                How it works
              </ActionLink>
            </Reveal>

            <Reveal delay={140}>
              <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-label text-steel">
                <span className="h-px w-10 bg-safety" aria-hidden="true" />
                For factory engineers
              </div>
            </Reveal>
          </div>

          <div className="relative order-1 lg:order-2 lg:col-span-8 lg:-mr-10">
            <div className="relative h-[360px] w-full overflow-hidden sm:h-[460px] lg:h-full lg:min-h-[560px]">
              <Image
                src="/images/bearing-hero.jpg"
                alt="Close-up of tapered roller bearings and machined steel gears on a dark workshop surface."
                fill
                priority
                sizes="(min-width: 1024px) 66vw, 100vw"
                className="object-cover"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-charcoal/10"
              />

              <div className="absolute left-5 top-5 flex items-center gap-2 bg-charcoal px-3 py-1.5 font-mono text-[10px] uppercase tracking-label text-ivory sm:left-7 sm:top-7">
                <span className="h-1.5 w-1.5 bg-safety" aria-hidden="true" />
                Fig. 01 — Roller bearing
              </div>

              <div className="absolute bottom-5 right-5 hidden border border-ivory/35 px-3 py-1.5 font-mono text-[10px] uppercase tracking-label text-ivory sm:block bg-charcoal">
                Specimen / inventory
              </div>

              <div
                aria-hidden="true"
                className="absolute right-5 top-5 h-8 w-8 border-r border-t border-safety sm:right-7 sm:top-7"
              />
              <div
                aria-hidden="true"
                className="absolute bottom-5 left-5 h-8 w-8 border-b border-l border-safety sm:bottom-7 sm:left-7"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-white/15">
        <div className="shell grid grid-cols-2 lg:grid-cols-4">
          {principles.map((item, index) => (
            <div
              key={item.id}
              className={`border-white/15 py-6 pr-4 ${
                index % 2 === 1 ? "border-l pl-4 lg:pl-6" : ""
              } ${index > 1 ? "border-t lg:border-t-0" : ""} ${
                index === 2 ? "lg:border-l" : ""
              } ${index > 0 ? "lg:pl-6" : ""}`}
            >
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-[10px] tracking-label text-safety">
                  {item.id}
                </span>
                <h2 className="font-display text-base uppercase tracking-wide">
                  {item.title}
                </h2>
              </div>
              <p className="mt-2 max-w-[26ch] text-xs leading-relaxed text-steel">
                {item.copy}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
