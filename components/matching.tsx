import Image from "next/image";
import { Check, FileCheck2, GitCompareArrows, ShieldQuestion } from "lucide-react";
import { Reveal } from "@/components/reveal";

const tiers = [
  {
    id: "T-01",
    tag: "Exact",
    title: "Exact designation",
    copy: "Same designation, same standard, same envelope. Shown first. No approval needed.",
    status: "Auto-approved",
    icon: Check,
    accent: true,
  },
  {
    id: "T-02",
    tag: "Cited",
    title: "Manufacturer cross-reference",
    copy: "A published equivalence between makers. The source is attached to the claim, not hidden behind a score.",
    status: "Source-backed",
    icon: FileCheck2,
    accent: false,
  },
  {
    id: "T-03",
    tag: "Qualified",
    title: "Qualified alternative",
    copy: "Fits the envelope but differs in clearance, sealing or rating. Requires an engineer to approve the change.",
    status: "Engineer approval",
    icon: GitCompareArrows,
    accent: false,
  },
  {
    id: "T-04",
    tag: "Unverified",
    title: "Unverified possibility",
    copy: "A similar listing without a traceable source. Visible in the long list, never recommended automatically.",
    status: "Not recommended",
    icon: ShieldQuestion,
    accent: false,
  },
];

const specs = [
  { label: "Source", a: "Requested part", b: "Manufacturer datasheet", c: "Unverified listing" },
  { label: "Bore", a: "25 mm", b: "25 mm", c: "30 mm", mismatch: true },
  { label: "Outer diameter", a: "52 mm", b: "52 mm", c: "62 mm", mismatch: true },
  { label: "Width", a: "15 mm", b: "15 mm", c: "16 mm" },
  { label: "Radial clearance", a: "CN", b: "C3", c: "CN" },
  { label: "Sealing", a: "2RS", b: "2RS", c: "2RS" },
];

const verdicts = [
  { label: "Exact match", tone: "orange" },
  { label: "Qualified alternative", tone: "steel" },
  { label: "Envelope rejected", tone: "muted" },
];

export function Matching() {
  return (
    <section id="matching" className="bg-ivory text-charcoal">
      <div className="shell flex items-center justify-between gap-4 border-b border-charcoal/20 py-3">
        <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
          04 / Matching
        </span>
        <span className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
          Rules first · Scores later
        </span>
      </div>

      <div className="shell py-16 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-12">
          <Reveal className="lg:col-span-8">
            <h2 className="display text-[11.5vw] leading-[0.84] sm:text-[9vw] lg:text-[6.4vw] xl:text-[6rem]">
              A match is
              <br />
              not a <span className="text-safety-deep">guess.</span>
            </h2>
          </Reveal>
          <Reveal delay={110} className="lg:col-span-4 lg:pt-3">
            <p className="border-l border-charcoal/25 pl-5 text-[15px] leading-relaxed text-charcoal/75">
              Similarity is not compatibility. SpareAid runs fixed engineering checks
              first, then shows every candidate with the reason it is there.
            </p>
          </Reveal>
        </div>

        <div className="mt-14 grid gap-10 lg:mt-20 lg:grid-cols-12 lg:gap-12">
          <Reveal className="lg:col-span-5">
            <div className="bg-charcoal p-6 text-ivory sm:p-8">
              <div className="flex items-center justify-between gap-4 border-b border-white/15 pb-4">
                <span className="font-mono text-[10px] uppercase tracking-label text-steel">
                  Specimen / 01
                </span>
                <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-label text-steel">
                  <span className="h-1.5 w-1.5 bg-safety" aria-hidden="true" />
                  Inspected
                </span>
              </div>

              <h3 className="mt-6 font-display text-5xl uppercase tracking-wide sm:text-6xl">
                6205-2RS
              </h3>
              <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-steel">
                Deep-groove ball bearing. Sealed both sides. General mechanical duty.
              </p>

              <div className="relative mt-6 aspect-[16/9] w-full overflow-hidden border border-white/15">
                <Image
                  src="/images/bearing-caliper.jpg"
                  alt="A sealed ball bearing beside digital vernier calipers on a scratched steel workbench."
                  fill
                  sizes="(min-width: 1024px) 40vw, 100vw"
                  className="object-cover"
                />
                <span className="absolute bottom-0 left-0 bg-charcoal px-2 py-1 font-mono text-[9px] uppercase tracking-label text-ivory">
                  Measured · 25 × 52 × 15
                </span>
              </div>

              <dl className="mt-6 divide-y divide-white/12 border-t border-white/15">
                {[
                  ["Bore", "25 mm"],
                  ["Outer diameter", "52 mm"],
                  ["Width", "15 mm"],
                  ["Sealing", "2RS / contact seal"],
                  ["Clearance", "CN"],
                  ["Standard", "ISO 15 / 6205"],
                ].map(([term, value]) => (
                  <div key={term} className="flex items-baseline justify-between py-2.5">
                    <dt className="font-mono text-[10px] uppercase tracking-label text-steel">
                      {term}
                    </dt>
                    <dd className="text-sm text-ivory">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Reveal>

          <div className="lg:col-span-7">
            <ul>
              {tiers.map((tier, index) => {
                const Icon = tier.icon;
                return (
                  <li key={tier.id}>
                    <Reveal delay={index * 70}>
                      <div className="grid grid-cols-[auto_1fr] gap-4 border-t border-charcoal/20 py-6 sm:gap-6">
                        <div className="flex flex-col items-start gap-4">
                          <span className="font-mono text-[10px] tracking-label text-charcoal/50">
                            {tier.id}
                          </span>
                          <span
                            className={`flex h-9 w-9 items-center justify-center border ${
                              tier.accent
                                ? "border-safety bg-safety text-charcoal"
                                : "border-charcoal/25 text-charcoal"
                            }`}
                          >
                            <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                          </span>
                        </div>
                        <div>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <h3 className="font-display text-2xl uppercase leading-none tracking-wide">
                              {tier.title}
                            </h3>
                            <span
                              className={`font-mono text-[9px] uppercase tracking-label ${
                                tier.accent ? "text-safety-ink" : "text-charcoal/55"
                              }`}
                            >
                              {tier.status}
                            </span>
                          </div>
                          <p className="mt-2 max-w-lg text-sm leading-relaxed text-charcoal/70">
                            {tier.copy}
                          </p>
                        </div>
                      </div>
                    </Reveal>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-charcoal/20" />

            <Reveal delay={120}>
              <div className="mt-8 border border-charcoal/20 p-5 sm:p-6">
                <p className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
                  Rule checks / run before any ranking
                </p>
                <ul className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  {[
                    "Envelope: bore, outer diameter, width",
                    "Duty: load rating and speed class",
                    "Interface: sealing and clearance",
                    "Traceability: cited source required",
                  ].map((check) => (
                    <li
                      key={check}
                      className="flex gap-2.5 text-[13px] leading-snug text-charcoal/70"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-safety"
                      />
                      {check}
                    </li>
                  ))}
                </ul>
                <p className="mt-4 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                  Deterministic and repeatable. A score never skips a rule.
                </p>
              </div>
            </Reveal>
          </div>
        </div>

        <Reveal className="mt-14 lg:mt-20">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
              Technical comparison / illustrative match output
            </p>
            <p className="font-mono text-[10px] uppercase tracking-label text-charcoal/60">
              Rule set R · 04 checks
            </p>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <caption className="sr-only">
                Illustrative comparison of three bearing candidates against requested part
                6205-2RS.
              </caption>
              <thead>
                <tr className="border-y border-charcoal/40">
                  <th scope="col" className="w-[22%] py-3 pr-4 font-mono text-[10px] font-normal uppercase tracking-label text-charcoal/60">
                    Attribute
                  </th>
                  <th scope="col" className="w-[26%] px-4 py-3 font-mono text-[10px] font-normal uppercase tracking-label text-charcoal">
                    6205-2RS
                    <span className="mt-1 block text-[9px] text-safety-ink">Requested</span>
                  </th>
                  <th scope="col" className="w-[26%] px-4 py-3 font-mono text-[10px] font-normal uppercase tracking-label text-charcoal">
                    6205-2RS · C3
                    <span className="mt-1 block text-[9px] text-charcoal/50">Alternative</span>
                  </th>
                  <th scope="col" className="w-[26%] px-4 py-3 font-mono text-[10px] font-normal uppercase tracking-label text-charcoal">
                    6206-2RS
                    <span className="mt-1 block text-[9px] text-charcoal/50">Candidate</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {specs.map((row) => (
                  <tr key={row.label} className="border-b border-charcoal/15">
                    <th scope="row" className="py-4 pr-4 font-mono text-[10px] font-normal uppercase tracking-label text-charcoal/60">
                      {row.label}
                    </th>
                    <td className="px-4 py-4 text-sm font-medium">{row.a}</td>
                    <td className="px-4 py-4 text-sm">
                      {row.b}
                      {row.label === "Radial clearance" ? (
                        <span className="ml-2 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                          Differs
                        </span>
                      ) : null}
                    </td>
                    <td className={`px-4 py-4 text-sm ${row.mismatch ? "text-safety-ink" : ""}`}>
                      {row.c}
                      {row.mismatch ? (
                        <span className="ml-2 font-mono text-[9px] uppercase tracking-label">
                          Mismatch
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="py-4 pr-4 font-mono text-[10px] font-normal uppercase tracking-label text-charcoal/60">
                    Verdict
                  </th>
                  {verdicts.map((verdict) => (
                    <td key={verdict.label} className="px-4 py-4">
                      <span
                        className={`inline-block border px-2 py-1 font-mono text-[9px] uppercase tracking-label ${
                          verdict.tone === "orange"
                            ? "border-safety text-safety-ink"
                            : verdict.tone === "steel"
                              ? "border-charcoal/30 text-charcoal/70"
                              : "border-transparent bg-charcoal/5 text-charcoal/40 line-through"
                        }`}
                      >
                        {verdict.label}
                      </span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-5 grid gap-4 border-t border-charcoal/20 pt-5 sm:grid-cols-2">
            <p className="text-sm leading-relaxed text-charcoal/70">
              The 6206 candidate fails the envelope check on bore and outer diameter. It
              never reaches the ranked list.
            </p>
            <p className="text-sm leading-relaxed text-charcoal/70">
              The C3 candidate fits, but a different clearance changes the duty. An
              engineer must accept it.
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
