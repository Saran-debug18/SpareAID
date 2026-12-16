import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-charcoal text-ivory">
      <header className="border-b border-white/15">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="SpareAid — marketing site" className="inline-flex">
            <Logo />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-label text-steel transition-colors hover:text-ivory"
          >
            <ArrowLeft aria-hidden="true" className="h-3 w-3" />
            Marketing site
          </Link>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:py-16">
        <section className="lg:col-span-5">
          <p className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-label text-safety">
            <span aria-hidden="true" className="h-1.5 w-1.5 bg-safety" />
            Secure access / Supabase Auth
          </p>
          <h1 className="mt-4 font-display text-4xl uppercase leading-[0.95] tracking-tightest sm:text-5xl">
            The right part.
            <br />
            The right people.
          </h1>
          <p className="mt-5 max-w-md text-[13px] leading-relaxed text-steel">
            Sign in to file spare-part requests, manage your holder&apos;s stock
            records or run MA-1.2 matching. Every action is tied to your signed-in
            account, not to an email typed into a form.
          </p>

          <ul className="mt-8 space-y-3 border-t border-white/10 pt-6">
            {[
              ["Session-bound identity", "Roles and holder ownership are stored on the server and checked on every API route."],
              ["Isolated stock", "A holder can read and edit only its own inventory. Engineers cannot change stock."],
              ["Engineer-owned requests", "An engineer sees only its own requests. T3 acknowledgement records the signed-in engineer."],
            ].map(([title, copy]) => (
              <li key={title} className="flex gap-3">
                <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-safety" strokeWidth={1.75} />
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-label text-ivory">{title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-steel">{copy}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="lg:col-span-7">
          <div className="border border-white/15 bg-ivory text-charcoal">{children}</div>
        </section>
      </main>
    </div>
  );
}
