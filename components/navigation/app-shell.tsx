"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { AppSidebar } from "@/components/navigation/app-sidebar";
import { AppTopbar } from "@/components/navigation/app-topbar";
import type { ShellUser } from "@/components/navigation/shell-user";

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: ShellUser;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawerOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return (
    <div className="min-h-screen bg-ivory text-charcoal">
      <a
        href="#app-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:bg-safety focus:px-4 focus:py-2 focus:font-mono focus:text-[11px] focus:uppercase focus:tracking-label focus:text-charcoal"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[268px] lg:block">
        <AppSidebar user={user} />
      </aside>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-charcoal/70"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Application navigation"
            className="absolute inset-y-0 left-0 flex w-[280px] max-w-[86vw] flex-col border-r border-white/15 bg-charcoal"
          >
            <div className="flex justify-end border-b border-white/10 p-2">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation"
                className="flex h-8 w-8 items-center justify-center text-steel transition-colors hover:text-ivory"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <AppSidebar user={user} onNavigate={() => setDrawerOpen(false)} />
            </div>
          </div>
        </div>
      ) : null}

      <div className="lg:pl-[268px]">
        <AppTopbar user={user} onOpenMenu={() => setDrawerOpen(true)} />

        <main
          id="app-main"
          className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>

        <footer className="mx-auto w-full max-w-[1500px] px-4 pb-8 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 pt-4">
            <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
              SpareAid console / Signed-in workspace
            </p>
            <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
              {user.email} · {user.role}
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
