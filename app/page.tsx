import { SiteHeader } from "@/components/site-header";
import { Hero } from "@/components/hero";
import { Problem } from "@/components/problem";
import { HowItWorks } from "@/components/how-it-works";
import { Matching } from "@/components/matching";
import { Verification } from "@/components/verification";
import { Sourcing } from "@/components/sourcing";
import { FinalCta } from "@/components/final-cta";
import { SiteFooter } from "@/components/site-footer";

export default function HomePage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-safety focus:px-4 focus:py-2 focus:font-mono focus:text-[11px] focus:uppercase focus:tracking-label focus:text-charcoal"
      >
        Skip to content
      </a>

      <SiteHeader />

      <main id="main">
        <Hero />
        <Problem />
        <HowItWorks />
        <Matching />
        <Verification />
        <Sourcing />
        <FinalCta />
      </main>

      <SiteFooter />
    </>
  );
}
