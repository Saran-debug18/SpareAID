"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  LogOut,
  Menu,
  Search,
  X,
} from "lucide-react";
import { initialsOf, navItemsForRole, roleLabel, routeLabels } from "@/lib/app-nav";
import type { ShellUser } from "@/components/navigation/shell-user";
import type { ActivityItemDto } from "~/lib/console/queries";

type Crumb = { label: string; href: string | null };

type SearchRequestRow = {
  id: string;
  reference: string;
  designation: string;
  quantity: number;
};

type SearchReservationRow = {
  id: string;
  reference: string;
  quantity: number;
  inventoryItem: { designation: string };
  request: { reference: string };
};

function useCrumbs(): Crumb[] {
  const pathname = usePathname();

  return useMemo(() => {
    const segments = pathname.split("/").filter(Boolean);
    const crumbs: Crumb[] = [];
    let href = "";

    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index];
      href += `/${segment}`;
      const label =
        routeLabels[segment] ??
        (segment.length <= 12 ? segment.toUpperCase() : segment);
      // `/requests/[id]` has no standalone page route; keep it as a non-link label
      // when nested under `/requests/[id]/matches` so Link does not prefetch a 404.
      const nonRoutableRequestId =
        index === 1 && segments[0] === "requests" && segments.length > 2;
      crumbs.push({ label, href: nonRoutableRequestId ? null : href });
    }

    if (crumbs.length === 0) return [{ label: "Overview", href: "/dashboard" }];
    return crumbs;
  }, [pathname]);
}

function shortTime(iso: string): string {
  return `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")}Z`;
}

export function AppTopbar({
  user,
  onOpenMenu,
}: {
  user: ShellUser;
  onOpenMenu: () => void;
}) {
  const crumbs = useCrumbs();
  const pathname = usePathname();
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<"notifications" | "profile" | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [activityItems, setActivityItems] = useState<ActivityItemDto[]>([]);
  const [activityLoaded, setActivityLoaded] = useState(false);
  const [unreadThreads, setUnreadThreads] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [searchRequests, setSearchRequests] = useState<SearchRequestRow[]>([]);
  const [searchReservations, setSearchReservations] = useState<SearchReservationRow[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const activityCacheRef = useRef<{ key: string; fetchedAt: number } | null>(null);
  const searchCacheRef = useRef<{ key: string; fetchedAt: number } | null>(null);

  const loadRecentActivity = useCallback(async (force = false) => {
    const cacheKey = `${user.email}:${user.role}`;
    const cached = activityCacheRef.current;
    if (!force && cached && cached.key === cacheKey && Date.now() - cached.fetchedAt < 15_000) {
      return;
    }
    try {
      const response = await fetch("/api/activity?page=1&pageSize=5", {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      const body = await response.json().catch(() => null);
      if (response.ok && Array.isArray(body?.data)) {
        setActivityItems(body.data as ActivityItemDto[]);
        activityCacheRef.current = { key: cacheKey, fetchedAt: Date.now() };
      }
    } catch {
      /* ignore transient topbar refresh errors */
    } finally {
      setActivityLoaded(true);
    }
  }, [user.email, user.role]);

  const loadSearchEntities = useCallback(async () => {
    const cacheKey = `${user.email}:${user.role}`;
    const cached = searchCacheRef.current;
    if (cached && cached.key === cacheKey && Date.now() - cached.fetchedAt < 15_000) {
      return;
    }
    try {
      if (user.role === "HOLDER") {
        const response = await fetch("/api/reservations?page=1&pageSize=12", {
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        const body = await response.json().catch(() => null);
        if (response.ok && Array.isArray(body?.data)) {
          setSearchReservations(body.data as SearchReservationRow[]);
          searchCacheRef.current = { key: cacheKey, fetchedAt: Date.now() };
        }
      } else if (user.role === "ENGINEER" || user.role === "ADMIN") {
        const response = await fetch("/api/requests?page=1&pageSize=12", {
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        const body = await response.json().catch(() => null);
        if (response.ok && Array.isArray(body?.data)) {
          setSearchRequests(body.data as SearchRequestRow[]);
          searchCacheRef.current = { key: cacheKey, fetchedAt: Date.now() };
        }
      }
    } catch {
      /* ignore transient search fetch errors */
    }
  }, [user.email, user.role]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setMenu(null);
      router.replace("/login");
      router.refresh();
    }
  }

  useEffect(() => {
    if (menu === "notifications") {
      void loadRecentActivity();
    }
  }, [menu, loadRecentActivity]);

  useEffect(() => {
    if (user.role !== "ENGINEER" && user.role !== "HOLDER") return;
    let active = true;
    async function loadUnread() {
      try {
        const res = await fetch("/api/verifications/unread", {
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        const body = await res.json().catch(() => null);
        if (active && res.ok && body?.data) {
          setUnreadThreads(Number(body.data.unreadThreads ?? 0));
          setUnreadMessages(Number(body.data.unreadMessages ?? 0));
        }
      } catch {
        /* ignore transient poll error */
      }
    }
    void loadUnread();
    return () => {
      active = false;
    };
  }, [pathname, user.role]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setMenu(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      void loadSearchEntities();
      const id = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(id);
    }
    setQuery("");
  }, [searchOpen, loadSearchEntities]);

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    const navMatches = navItemsForRole(user.role).filter(
      (item) =>
        !term ||
        item.label.toLowerCase().includes(term) ||
        item.description.toLowerCase().includes(term),
    );
    const requestMatches = searchRequests.filter(
      (request) =>
        !term ||
        request.reference.toLowerCase().includes(term) ||
        request.designation.toLowerCase().includes(term),
    );
    const reservationMatches = searchReservations.filter(
      (r) =>
        !term ||
        r.reference.toLowerCase().includes(term) ||
        r.inventoryItem.designation.toLowerCase().includes(term) ||
        r.request.reference.toLowerCase().includes(term),
    );

    return {
      navMatches,
      requestMatches: requestMatches.slice(0, 4),
      reservationMatches: reservationMatches.slice(0, 4),
    };
  }, [query, user.role, searchRequests, searchReservations]);

  const current = crumbs[crumbs.length - 1];

  return (
    <header className="sticky top-0 z-30 border-b border-charcoal/15 bg-ivory">
      <div className="mx-auto flex h-14 w-full max-w-[1500px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open navigation"
          className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center border border-charcoal/20 text-charcoal transition-colors hover:border-charcoal hover:bg-charcoal hover:text-ivory lg:hidden"
        >
          <Menu aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <nav aria-label="Breadcrumb" className="hidden min-w-0 md:block">
          <ol className="flex items-center gap-2">
            {crumbs.map((crumb, index) => {
              const last = index === crumbs.length - 1;
              return (
                <li key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-2">
                  {index > 0 ? (
                    <ChevronRight
                      aria-hidden="true"
                      className="h-3 w-3 shrink-0 text-charcoal/30"
                    />
                  ) : null}
                  {last || !crumb.href ? (
                    <span
                      aria-current={last ? "page" : undefined}
                      className={`truncate font-mono text-[10px] uppercase tracking-label ${
                        last ? "text-charcoal" : "text-charcoal/45"
                      }`}
                    >
                      {crumb.label}
                    </span>
                  ) : (
                    <Link
                      href={crumb.href}
                      className="truncate font-mono text-[10px] uppercase tracking-label text-charcoal/50 transition-colors hover:text-charcoal"
                    >
                      {crumb.label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>

        <p className="truncate font-mono text-[10px] uppercase tracking-label text-charcoal md:hidden">
          {current?.label}
        </p>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={searchOpen}
            className="flex h-9 items-center gap-2 border border-charcoal/20 px-2.5 text-charcoal/60 transition-colors hover:border-charcoal hover:text-charcoal"
          >
            <Search aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden font-mono text-[9px] uppercase tracking-label sm:inline">
              Search
            </span>
            <kbd className="hidden border border-charcoal/20 px-1 py-0.5 font-mono text-[8px] tracking-label text-charcoal/45 sm:inline">
              Ctrl K
            </kbd>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setMenu((open) => (open === "notifications" ? null : "notifications"))
              }
              aria-label={`Recent activity (${activityItems.length})`}
              aria-expanded={menu === "notifications"}
              aria-haspopup="true"
              className="relative flex h-9 w-9 items-center justify-center border border-charcoal/20 text-charcoal/70 transition-colors hover:border-charcoal hover:text-charcoal"
            >
              <Bell aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              {unreadMessages > 0 || activityItems.length > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -right-[3px] -top-[3px] flex h-3.5 w-3.5 items-center justify-center bg-safety font-mono text-[8px] leading-none text-charcoal"
                >
                  {unreadMessages > 0 ? unreadMessages : activityItems.length}
                </span>
              ) : null}
            </button>

            {menu === "notifications" ? (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Close notifications"
                  className="fixed inset-0 z-10 cursor-default"
                  onClick={() => setMenu(null)}
                />
                <div className="absolute right-0 z-20 mt-2 w-[min(88vw,320px)] border border-charcoal/20 bg-white">
                  {unreadMessages > 0 ? (
                    <Link
                      href="/verification"
                      onClick={() => setMenu(null)}
                      className="flex items-center justify-between border-b border-charcoal/15 bg-safety/15 px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-charcoal hover:bg-safety/25"
                    >
                      <span>
                        {unreadMessages} unread check message{unreadMessages === 1 ? "" : "s"} ({unreadThreads}{" "}
                        thread{unreadThreads === 1 ? "" : "s"})
                      </span>
                      <ChevronRight aria-hidden="true" className="h-3 w-3 shrink-0" />
                    </Link>
                  ) : null}
                  <p className="border-b border-charcoal/15 px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-charcoal/50">
                    Recent activity · live audit
                  </p>
                  {!activityLoaded ? (
                    <p className="px-4 py-4 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                      Loading…
                    </p>
                  ) : activityItems.length === 0 ? (
                    <p className="px-4 py-4 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                      No audit events recorded for your account yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-charcoal/10">
                      {activityItems.slice(0, 4).map((event) => (
                        <li key={event.id} className="px-4 py-3">
                          <p className="text-[12px] leading-snug text-charcoal">
                            {event.summary}
                          </p>
                          <p className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                            {event.reference ?? event.requestReference ?? event.action} ·{" "}
                            {shortTime(event.createdAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link
                    href="/activity"
                    onClick={() => setMenu(null)}
                    className="flex items-center justify-between border-t border-charcoal/15 px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-charcoal/60 hover:text-charcoal"
                  >
                    Open activity log
                    <ChevronRight aria-hidden="true" className="h-3 w-3" />
                  </Link>
                </div>
              </>
            ) : null}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenu((open) => (open === "profile" ? null : "profile"))}
              aria-expanded={menu === "profile"}
              aria-haspopup="true"
              className="flex h-9 items-center gap-2 border border-charcoal/20 pl-1 pr-2 text-left transition-colors hover:border-charcoal"
            >
              <span
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center bg-charcoal font-mono text-[9px] tracking-label text-ivory"
              >
                {initialsOf(user.name)}
              </span>
              <span className="hidden font-mono text-[9px] uppercase tracking-label text-charcoal lg:inline">
                {user.name}
              </span>
              <ChevronDown
                aria-hidden="true"
                className="h-3 w-3 text-charcoal/50"
                strokeWidth={1.75}
              />
            </button>

            {menu === "profile" ? (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Close profile menu"
                  className="fixed inset-0 z-10 cursor-default"
                  onClick={() => setMenu(null)}
                />
                <div className="absolute right-0 z-20 mt-2 w-[min(88vw,280px)] border border-charcoal/20 bg-white">
                  <div className="border-b border-charcoal/15 px-4 py-3">
                    <p className="text-[13px] text-charcoal">{user.name}</p>
                    <p className="mt-0.5 break-all font-mono text-[9px] tracking-label text-charcoal/45">
                      {user.email}
                    </p>
                    <p className="mt-0.5 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                      {roleLabel(user.role)}
                      {user.holder ? ` · ${user.holder.code}` : ""}
                    </p>
                    <p className="mt-2 inline-flex items-center gap-1.5 border border-safety-ink/40 bg-safety/10 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-label text-safety-ink">
                      <Check aria-hidden="true" className="h-2.5 w-2.5" />
                      Signed in · Supabase Auth
                    </p>
                  </div>
                  <ul className="py-1">
                    {[
                      { href: "/settings", label: "Profile and settings" },
                      { href: "/activity", label: "Activity log" },
                      { href: "/", label: "Marketing site" },
                    ].map((item) => (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => setMenu(null)}
                          className="block px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-charcoal/70 transition-colors hover:bg-ivory hover:text-charcoal"
                        >
                          {item.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="flex w-full items-center justify-between border-t border-charcoal/15 px-4 py-2.5 text-left font-mono text-[9px] uppercase tracking-label text-charcoal/70 transition-colors hover:bg-ivory hover:text-charcoal disabled:cursor-not-allowed disabled:text-charcoal/35"
                  >
                    {signingOut ? "Signing out" : "Sign out"}
                    <LogOut aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {searchOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-charcoal/70 px-4 pt-[10vh]">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close search"
            className="absolute inset-0 cursor-default"
            onClick={() => setSearchOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Search or navigate"
            className="relative w-full max-w-xl border border-charcoal/25 bg-ivory"
          >
            <div className="flex items-center gap-3 border-b border-charcoal/20 px-4 py-3">
              <Search aria-hidden="true" className="h-4 w-4 text-charcoal/50" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search requests, reservations or screens"
                aria-label="Search requests, reservations or screens"
                className="w-full bg-transparent font-mono text-[12px] uppercase tracking-label text-charcoal placeholder:text-charcoal/35 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="flex h-7 w-7 items-center justify-center border border-charcoal/20 text-charcoal/60 hover:text-charcoal"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="max-h-[56vh] overflow-y-auto">
              {results.navMatches.length > 0 ? (
                <div className="border-b border-charcoal/15 py-2">
                  <p className="px-4 py-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                    Screens
                  </p>
                  <ul>
                    {results.navMatches.map((item) => {
                      const Icon = item.icon;
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => setSearchOpen(false)}
                            className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-white"
                          >
                            <Icon
                              aria-hidden="true"
                              className="h-3.5 w-3.5 text-charcoal/50"
                              strokeWidth={1.75}
                            />
                            <span className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                              {item.label}
                            </span>
                            <span className="ml-auto hidden text-[11px] text-charcoal/45 sm:block">
                              {item.description}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {results.requestMatches.length > 0 ? (
                <div className="py-2">
                  <p className="px-4 py-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                    Requests · live PostgreSQL
                  </p>
                  <ul>
                    {results.requestMatches.map((request) => (
                      <li key={request.id}>
                        <Link
                          href={`/requests/${encodeURIComponent(request.id)}/matches`}
                          onClick={() => setSearchOpen(false)}
                          className="flex items-baseline gap-3 px-4 py-2.5 transition-colors hover:bg-white"
                        >
                          <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                            {request.reference}
                          </span>
                          <span className="text-[13px] text-charcoal">
                            {request.designation}
                          </span>
                          <span className="ml-auto font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                            {request.quantity} pcs
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {results.reservationMatches.length > 0 ? (
                <div className="py-2">
                  <p className="px-4 py-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                    Reservations · live PostgreSQL
                  </p>
                  <ul>
                    {results.reservationMatches.map((reservation) => (
                      <li key={reservation.id}>
                        <Link
                          href="/reservations"
                          onClick={() => setSearchOpen(false)}
                          className="flex items-baseline gap-3 px-4 py-2.5 transition-colors hover:bg-white"
                        >
                          <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                            {reservation.reference}
                          </span>
                          <span className="text-[13px] text-charcoal">
                            {reservation.inventoryItem.designation}
                          </span>
                          <span className="ml-auto font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                            {reservation.quantity} pcs
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {results.navMatches.length === 0 &&
              results.requestMatches.length === 0 &&
              results.reservationMatches.length === 0 ? (
                <p className="px-4 py-8 text-center font-mono text-[10px] uppercase tracking-label text-charcoal/45">
                  No screen or record matches that term
                </p>
              ) : null}
            </div>

            <p className="border-t border-charcoal/15 px-4 py-2 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
              Esc to close · Scoped to your signed-in role
            </p>
          </div>
        </div>
      ) : null}
    </header>
  );
}
