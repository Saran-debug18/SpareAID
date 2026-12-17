import { Logo } from "@/components/logo";
import { ActionLink } from "@/components/action-link";

const links = [
  { href: "#how", label: "How it works" },
  { href: "#matching", label: "Matching" },
  { href: "#verification", label: "Verification" },
  { href: "#sourcing", label: "Sourcing" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/15 bg-charcoal">
      <div className="shell flex h-16 items-center justify-between gap-6">
        <a href="#top" aria-label="SpareAid — back to top">
          <Logo />
        </a>

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-8">
            {links.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className="link-underline font-mono text-[10px] uppercase tracking-label text-steel transition-colors hover:text-ivory"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-3 sm:gap-4">
          <span className="hidden items-center gap-2 font-mono text-[10px] uppercase tracking-label text-steel xl:flex">
            <span className="h-1.5 w-1.5 bg-safety" aria-hidden="true" />
            Industrial sourcing network
          </span>
          <a
            href="/login"
            className="whitespace-nowrap font-mono text-[9px] uppercase tracking-label text-steel transition-colors hover:text-ivory sm:text-[10px]"
          >
            Sign in
          </a>
          <ActionLink href="#start" className="px-3 py-2 text-[9px] sm:px-5 sm:py-2.5 sm:text-[10px]">
            Find a spare
          </ActionLink>
        </div>
      </div>

      <div className="border-t border-white/10 lg:hidden">
        <nav aria-label="Sections" className="shell">
          <ul className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2.5 sm:justify-start sm:gap-x-6">
            {links.map((link) => (
              <li key={link.href} className="shrink-0">
                <a
                  href={link.href}
                  className="font-mono text-[9px] uppercase tracking-label text-steel transition-colors hover:text-ivory"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
