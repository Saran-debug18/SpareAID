import { BadgeCheck, Check, Clock3, MapPin, PackageCheck, Send } from "lucide-react";
import { Reveal } from "@/components/reveal";

const checks = [
  { icon: BadgeCheck, title: "Designation confirmed", copy: "The holder reads the marking on the part, not the label on the box." },
  { icon: PackageCheck, title: "Quantity counted", copy: "Available pieces on the shelf at the moment of the request." },
  { icon: Check, title: "Condition declared", copy: "New, used or reconditioned. Packaging and seal stated plainly." },
  { icon: Clock3, title: "Timestamp attached", copy: "The confirmation carries a time. Old proof is not current stock." },
];

export function Verification() {
  return (
    <section id="verification" className="bg-charcoal text-ivory">
      <div className="shell flex items-center justify-between gap-4 border-b border-white/15 py-3">
        <span className="font-mono text-[10px] uppercase tracking-label text-steel">
          05 / Verification
        </span>
        <span className="font-mono text-[10px] uppercase tracking-label text-steel">
          Physical confirmation · Holder side
        </span>
      </div>

      <div className="shell py-16 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-12">
          <Reveal className="lg:col-span-8">
            <h2 className="display text-[11vw] leading-[0.84] sm:text-[8.6vw] lg:text-[6vw] xl:text-[5.6rem]">
              A stock record is
              <br />
              not proof of <span className="text-safety">stock.</span>
            </h2>
          </Reveal>
          <Reveal delay={110} className="lg:col-span-4 lg:pt-3">
            <p className="border-l border-white/20 pl-5 text-[15px] leading-relaxed text-steel">
              SpareAid asks the holder a short, specific question. A person walks to the
              shelf and answers with what is physically there.
            </p>
          </Reveal>
        </div>

        <div className="mt-14 grid gap-12 lg:mt-20 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-5">
            <ul>
              {checks.map((check, index) => {
                const Icon = check.icon;
                return (
                  <li key={check.title}>
                    <Reveal delay={index * 70}>
                      <div className="flex gap-5 border-t border-white/15 py-5">
                        <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-safety" strokeWidth={1.75} />
                        <div>
                          <h3 className="font-display text-lg uppercase tracking-wide">
                            {check.title}
                          </h3>
                          <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-steel">
                            {check.copy}
                          </p>
                        </div>
                      </div>
                    </Reveal>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-white/15" />

            <Reveal delay={120}>
              <div className="mt-8 grid grid-cols-3 border border-white/15">
                {[
                  ["01", "Request", "14:21"],
                  ["02", "Shelf check", "14:29"],
                  ["03", "Confirmed", "14:32"],
                ].map(([id, label, time]) => (
                  <div
                    key={id}
                    className="border-white/15 p-3 [&:not(:first-child)]:border-l sm:p-4"
                  >
                    <span className="font-mono text-[9px] tracking-label text-safety">
                      {id}
                    </span>
                    <p className="mt-1.5 font-mono text-[9px] uppercase leading-tight tracking-label text-ivory">
                      {label}
                    </p>
                    <p className="mt-1 font-mono text-[9px] tracking-label text-steel">
                      {time}
                    </p>
                  </div>
                ))}
              </div>

              <p className="mt-8 border border-safety/60 bg-white/[0.03] p-4 font-mono text-[9px] uppercase leading-relaxed tracking-label text-steel">
                <span className="text-safety">Note —</span> this is a product workflow
                illustration. It is not a real verified transaction.
              </p>
            </Reveal>
          </div>

          <Reveal delay={100} className="lg:col-span-7">
            <div className="border border-white/20 bg-ink">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center border border-white/20 font-mono text-[10px] text-steel">
                    DE
                  </span>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-label text-ivory">
                      Holder / DE-0472
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-label text-steel">
                      <MapPin aria-hidden="true" className="h-3 w-3" />
                      12 km · Messaging channel
                    </p>
                  </div>
                </div>
                <span className="flex items-center gap-2 border border-safety/60 px-2 py-1 font-mono text-[9px] uppercase tracking-label text-safety">
                  <span className="h-1.5 w-1.5 bg-safety" aria-hidden="true" />
                  Confirmed
                </span>
              </div>

              <div className="space-y-4 px-5 py-6 sm:px-7">
                <p className="text-center font-mono text-[9px] uppercase tracking-label text-steel/60">
                  Today · 14:21
                </p>

                <div className="ml-auto max-w-[92%] border border-white/15 bg-white/[0.04] p-4 sm:max-w-[86%]">
                  <p className="font-mono text-[9px] uppercase tracking-label text-steel">
                    Stock check request
                  </p>
                  <p className="mt-3 font-display text-2xl uppercase tracking-wide">
                    6205-2RS
                  </p>
                  <dl className="mt-3 divide-y divide-white/10 border-t border-white/10">
                    <div className="flex items-baseline justify-between gap-4 py-2">
                      <dt className="font-mono text-[9px] uppercase tracking-label text-steel">
                        Requested quantity
                      </dt>
                      <dd className="whitespace-nowrap text-sm">4 pcs</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-4 py-2">
                      <dt className="font-mono text-[9px] uppercase tracking-label text-steel">
                        Needed
                      </dt>
                      <dd className="whitespace-nowrap text-sm">As soon as possible</dd>
                    </div>
                  </dl>
                  <p className="mt-3 flex items-center justify-end gap-2 font-mono text-[9px] uppercase tracking-label text-steel">
                    Sent <Send aria-hidden="true" className="h-3 w-3" />
                  </p>
                </div>

                <div className="max-w-[92%] border border-white/20 bg-white/[0.07] p-4 sm:max-w-[86%]">
                  <p className="font-mono text-[9px] uppercase tracking-label text-steel">
                    Holder reply
                  </p>
                  <p className="mt-2 text-sm text-ivory">Checked the shelf. See details.</p>

                  <dl className="mt-4 divide-y divide-white/10 border-t border-white/10">
                    {[
                      ["Confirmed designation", "6205-2RS"],
                      ["Available quantity", "5 pcs"],
                      ["Condition", "New · unopened box"],
                      ["Sealing", "2RS on both sides"],
                    ].map(([term, value]) => (
                      <div key={term} className="flex items-baseline justify-between gap-4 py-2">
                        <dt className="font-mono text-[9px] uppercase tracking-label text-steel">
                          {term}
                        </dt>
                        <dd className="whitespace-nowrap text-right text-sm text-ivory">{value}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-label text-safety">
                      <Check aria-hidden="true" className="h-3 w-3" />
                      Physically confirmed
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-label text-steel">
                      14:32
                    </span>
                  </div>
                </div>

                <p className="text-center font-mono text-[9px] uppercase tracking-label text-steel/60">
                  Verification logged · 11 min round trip
                </p>
              </div>

              <div className="border-t border-white/15 px-5 py-3 font-mono text-[9px] uppercase tracking-label text-steel sm:px-7">
                Telegram-style workflow illustration · not a live chat
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
