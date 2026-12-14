import Image from "next/image";
import { Reveal } from "@/components/reveal";

const problems = [
  {
    id: "01",
    title: "Inventory is fragmented",
    copy: "Stock lives in spreadsheets, chat threads and paper cards. Every holder keeps a different record.",
  },
  {
    id: "02",
    title: "Listings may be outdated",
    copy: "A part stays listed after it was used last quarter. Nobody updates the shelf.",
  },
  {
    id: "03",
    title: "Compatibility is uncertain",
    copy: "A similar number is not the same part. Clearance, sealing and rating decide the fit.",
  },
  {
    id: "04",
    title: "Availability is not guaranteed",
    copy: "A stock record is a claim. Only a physical check on the shelf turns it into supply.",
  },
];

export function Problem() {
  return (
    <section id="problem" className="bg-ivory text-charcoal">
      <div className="shell flex items-center justify-between gap-4 border-b border-charcoal/20 py-3">
        <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
          02 / The problem
        </span>
        <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
          Fragmented supply · Unconfirmed stock
        </span>
      </div>

      <div className="shell py-16 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-10">
          <Reveal className="lg:col-span-8">
            <h2 className="display text-[11.5vw] leading-[0.84] sm:text-[9vw] lg:text-[6.4vw] xl:text-[6rem]">
              One missing component.
              <br />
              An entire line on hold.
            </h2>
          </Reveal>

          <Reveal delay={120} className="lg:col-span-4 lg:pt-4">
            <div className="border-l border-charcoal/25 pl-5">
              <p className="text-[15px] leading-relaxed text-charcoal/75">
                A stopped line does not wait for a catalogue. It waits for a part that
                physically exists, that fits, and that someone can reach today.
              </p>
              <p className="mt-6 font-mono text-[10px] uppercase leading-relaxed tracking-label text-charcoal/55">
                Search is not the hard part.
                <br />
                Certainty is.
              </p>
            </div>
          </Reveal>
        </div>

        <div className="mt-14 grid gap-10 lg:mt-20 lg:grid-cols-12 lg:gap-12">
          <Reveal className="lg:col-span-6">
            <figure className="relative">
              <div className="relative aspect-[4/3] w-full overflow-hidden">
                <Image
                  src="/images/line-stopped.jpg"
                  alt="Close-up of a rusted drive chain and sprocket on an idle factory line, with conveyor rollers fading into shadow."
                  fill
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  className="object-cover"
                />
                <div className="absolute left-0 top-0 flex items-center gap-2 bg-safety px-3 py-1.5 font-mono text-[10px] uppercase tracking-label text-charcoal">
                  <span className="h-1.5 w-1.5 bg-charcoal" aria-hidden="true" />
                  Line state / Halted
                </div>
              </div>
              <figcaption className="mt-3 flex justify-between gap-4 font-mono text-[9px] uppercase tracking-label text-charcoal/55">
                <span>Fig. 02 — Idle drive assembly</span>
                <span>Reference imagery</span>
              </figcaption>
            </figure>
          </Reveal>

          <div className="lg:col-span-6">
            <ul>
              {problems.map((item, index) => (
                <li key={item.id}>
                  <Reveal delay={index * 70}>
                    <div className="grid grid-cols-[auto_1fr] gap-5 border-t border-charcoal/20 py-5 sm:gap-8 lg:py-6">
                      <span className="font-mono text-[11px] tracking-label text-safety-ink">
                        {item.id}
                      </span>
                      <div>
                        <h3 className="font-display text-xl uppercase leading-none tracking-wide sm:text-2xl">
                          {item.title}
                        </h3>
                        <p className="mt-2 max-w-md text-sm leading-relaxed text-charcoal/70">
                          {item.copy}
                        </p>
                      </div>
                    </div>
                  </Reveal>
                </li>
              ))}
            </ul>
            <div className="border-t border-charcoal/20" />
          </div>
        </div>
      </div>
    </section>
  );
}
