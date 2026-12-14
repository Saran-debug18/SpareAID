"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { Logo } from "@/components/logo";
import { isActivePath, navItems } from "@/lib/app-nav";

const groups = [
  { label: "Operations", items: navItems.slice(0, 3) },
  { label: "Network", items: navItems.slice(3, 6) },
  { label: "Records", items: navItems.slice(6) },
];

const counters: Record<string, string> = {
  "/verification": "03",
  "/reservations": "02",
};

export function AppSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <div className="flex h-full min-h-0 flex-col bg-charcoal text-ivory">
      <div className="border-b border-white/10 px-5 py-5">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          aria-label="SpareAid — operations overview"
          className="inline-flex"
        >
          <Logo />
        </Link>
        <p className="mt-2.5 pl-[36px] font-mono text-[8px] uppercase tracking-label text-steel">
          Operations console / Demo
        </p>
      </div>

      <nav aria-label="Application" className="min-h-0 flex-1 overflow-y-auto py-4">
        {groups.map((group) => (
          <div key={group.label} className="mb-5 last:mb-0">
            <p className="px-5 pb-1.5 font-mono text-[8px] uppercase tracking-label text-steel/60">
              {group.label}
            </p>
            <ul>
              {group.items.map((item) => {
                const active = isActivePath(pathname, item.href);
                const Icon = item.icon;
                const count = counters[item.href];

                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex items-center gap-3 py-2.5 pl-5 pr-4 transition-colors duration-200 ${
                        active
                          ? "bg-white/[0.06] text-ivory"
                          : "text-steel hover:bg-white/[0.03] hover:text-ivory"
                      }`}
                    >
                      {active ? (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-0 w-[2px] bg-safety"
                        />
                      ) : null}
                      <Icon
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-safety" : "text-steel/80 group-hover:text-ivory"
                        }`}
                        strokeWidth={1.75}
                      />
                      <span className="font-mono text-[10px] uppercase tracking-label">
                        {item.label}
                      </span>
                      {count ? (
                        <span className="ml-auto border border-white/20 px-1.5 py-0.5 font-mono text-[8px] tracking-label text-steel">
                          {count}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-white/25 font-mono text-[10px] tracking-label text-ivory">
            DE
          </span>
          <div className="min-w-0">
            <p className="truncate text-[12px] text-ivory">Demo Engineer</p>
            <p className="truncate font-mono text-[8px] uppercase tracking-label text-steel">
              Maintenance Engineer
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border border-safety/50 px-2 py-1.5">
          <span className="flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-safety">
            <span aria-hidden="true" className="h-1.5 w-1.5 bg-safety" />
            Demo environment
          </span>
          <span className="font-mono text-[8px] uppercase tracking-label text-steel">
            No live data
          </span>
        </div>

        <Link
          href="/"
          className="mt-3 flex items-center justify-between gap-2 py-1 font-mono text-[9px] uppercase tracking-label text-steel transition-colors hover:text-ivory"
        >
          Marketing site
          <ArrowUpRight aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
        </Link>
      </div>
    </div>
  );
}
