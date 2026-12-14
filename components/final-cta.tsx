import { ActionLink } from "@/components/action-link";
import { Reveal } from "@/components/reveal";

export function FinalCta() {
  return (
    <section id="start" className="relative overflow-hidden bg-charcoal text-ivory">
      <div className="blueprint-dark absolute inset-0" aria-hidden="true" />

      <div className="shell relative py-20 lg:py-28">
        <div className="flex items-center gap-3 border-b border-white/15 pb-4 font-mono text-[10px] uppercase tracking-label text-steel">
          <span className="h-1.5 w-1.5 bg-safety" aria-hidden="true" />
          07 / Start here
        </div>

        <Reveal className="pt-12">
          <h2 className="display text-[8.6vw] leading-[0.84] lg:text-[9.2vw] xl:text-[8.6rem]">
            When production stops,
            <br />
            find the <span className="text-safety">next move.</span>
          </h2>
        </Reveal>

        <div className="mt-12 grid gap-10 border-t border-white/15 pt-8 lg:grid-cols-12">
          <Reveal className="lg:col-span-7">
            <ActionLink href="#top" className="min-w-[240px]">
              Explore SpareAid
            </ActionLink>
            <p className="mt-6 max-w-sm font-mono text-[9px] uppercase leading-relaxed tracking-label text-steel">
              Discover nearby parts. Match with evidence. Confirm the shelf. Reserve what
              is real.
            </p>
          </Reveal>

          <Reveal delay={100} className="lg:col-span-5 lg:pl-10">
            <p className="font-mono text-[10px] uppercase leading-relaxed tracking-label text-steel">
              AI reads the mess.
              <br />
              Rules decide the match.
              <br />
              Engineers approve.
              <br />
              <span className="text-safety">Holders confirm the shelf.</span>
            </p>

            <div className="mt-6 grid max-w-[260px] grid-cols-2 gap-px border border-white/15 bg-white/15">
              {["Discover", "Match", "Verify", "Reserve"].map((item) => (
                <div
                  key={item}
                  className="bg-charcoal px-3 py-3 font-mono text-[9px] uppercase tracking-label text-steel"
                >
                  <span className="mb-1.5 block text-safety" aria-hidden="true">
                    +
                  </span>
                  {item}
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
