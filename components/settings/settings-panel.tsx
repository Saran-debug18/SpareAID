"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RotateCcw } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { Panel } from "@/components/app/panel";

type Prefs = {
  verification: boolean;
  expiry: boolean;
  digest: boolean;
};

export function SettingsPanel() {
  const [prefs, setPrefs] = useState<Prefs>({
    verification: true,
    expiry: true,
    digest: false,
  });
  const [saved, setSaved] = useState<string | null>(null);
  const [resetNote, setResetNote] = useState<string | null>(null);

  const rows: { id: keyof Prefs; label: string; copy: string }[] = [
    {
      id: "verification",
      label: "Verification alerts",
      copy: "Show a notice when a holder answers a check request.",
    },
    {
      id: "expiry",
      label: "Reservation expiry warning",
      copy: "Warn before an active hold passes its expiry time.",
    },
    {
      id: "digest",
      label: "Daily sourcing digest",
      copy: "Summarise open requests and stale records once a day.",
    },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Panel
        className="lg:col-span-5"
        title="Profile"
        meta="Read-only in the demo"
        bodyClassName="p-0"
      >
        <div className="flex items-center gap-3 border-b border-charcoal/10 px-4 py-4">
          <span className="flex h-12 w-12 items-center justify-center border border-charcoal/25 bg-charcoal font-mono text-[12px] tracking-label text-ivory">
            DE
          </span>
          <div>
            <p className="text-[15px] text-charcoal">Demo Engineer</p>
            <p className="mt-0.5 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
              Maintenance Engineer
            </p>
          </div>
        </div>

        <dl className="divide-y divide-charcoal/10">
          {[
            ["Name", "Demo Engineer"],
            ["Role", "Maintenance Engineer"],
            ["Site", "Site A / Maintenance"],
            ["Access", "Engineer · demo role"],
            ["Environment", "Demo · no live data"],
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex items-baseline justify-between gap-4 px-4 py-2.5"
            >
              <dt className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                {label}
              </dt>
              <dd className="text-right text-[12px] text-charcoal">{value}</dd>
            </div>
          ))}
        </dl>

        <p className="border-t border-charcoal/15 px-4 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35">
          No account system, password or session exists in this build.
        </p>
      </Panel>

      <Panel
        className="lg:col-span-7"
        title="Preferences"
        meta="Saved in this browser session only"
        bodyClassName="p-0"
      >
        <ul className="divide-y divide-charcoal/10">
          {rows.map((row) => {
            const checked = prefs[row.id];
            return (
              <li key={row.id} className="flex items-start justify-between gap-4 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-[13px] text-charcoal">{row.label}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-charcoal/50">
                    {row.copy}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  aria-label={row.label}
                  onClick={() => {
                    setPrefs((current) => ({ ...current, [row.id]: !checked }));
                    setSaved(null);
                  }}
                  className={`relative mt-0.5 h-6 w-11 shrink-0 border transition-colors ${
                    checked
                      ? "border-charcoal bg-charcoal"
                      : "border-charcoal/25 bg-white"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 transition-all ${
                      checked ? "left-[22px] bg-safety" : "left-0.5 bg-charcoal/30"
                    }`}
                  />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-wrap items-center gap-3 border-t border-charcoal/15 bg-ivory/40 px-4 py-3">
          <button
            type="button"
            onClick={() => setSaved("Preferences kept for this browser session. Nothing was saved on a server.")}
            className={btn.dark}
          >
            Save preferences
          </button>
          <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            No email is sent
          </p>
        </div>
        {saved ? (
          <p
            role="status"
            className="border-t border-charcoal/10 px-4 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/55"
          >
            {saved}
          </p>
        ) : null}
      </Panel>

      <Panel
        className="lg:col-span-12"
        title="Demo environment"
        meta="Frontend milestone"
        bodyClassName="p-4 sm:p-5"
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <div>
            <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Data source
            </p>
            <p className="mt-1.5 font-mono text-[10px] text-charcoal">
              lib/spareaid-data.ts
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-charcoal/55">
              Typed mock records, separate from the screens. A later backend can replace
              this module without a UI rewrite.
            </p>
          </div>
          <div>
            <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Not connected
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-charcoal/55">
              Database, authentication, Telegram, file parsing and reservations are not
              live. All holder answers are simulated.
            </p>
          </div>
          <div>
            <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Reset
            </p>
            <button
              type="button"
              onClick={() =>
                setResetNote("Nothing was reset. The demo data is fixed in the source file.")
              }
              className={`${btn.outline} mt-2 px-3 py-2 text-[9px]`}
            >
              <RotateCcw aria-hidden="true" className="h-3 w-3" />
              Reset demo data
            </button>
            {resetNote ? (
              <p
                role="status"
                className="mt-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/50"
              >
                {resetNote}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 pt-4">
          <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            SpareAid console / demo build
          </p>
          <Link href="/" className={btn.quiet}>
            Marketing site
            <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
          </Link>
        </div>
      </Panel>
    </div>
  );
}
