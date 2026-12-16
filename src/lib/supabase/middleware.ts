import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { getSupabaseConfig, supabaseCookieOptions } from "./config.ts";

/**
 * Refresh the Supabase Auth session and gate protected routes.
 *
 * This is the first gate, not the only one: every protected API route and the
 * console layout also validate the session on the server. Role checks never
 * happen here.
 */

const PUBLIC_PAGES = new Set(["/", "/login", "/signup"]);

function redirectWithCookies(target: URL, source: NextResponse) {
  const redirect = NextResponse.redirect(target);
  for (const cookie of source.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  return redirect;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  let config;
  try {
    config = getSupabaseConfig();
  } catch {
    // Configuration is missing. Public pages still work. Protected routes fail
    // closed in their own handlers and layout.
    return response;
  }

  const supabase = createServerClient(config.url, config.anonKey, {
    cookieOptions: supabaseCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  let user = null;
  try {
    const result = await supabase.auth.getUser();
    user = result.data.user;
  } catch {
    user = null;
  }

  const { pathname, search } = request.nextUrl;
  const api = pathname.startsWith("/api/");

  if (!user) {
    // API routes enforce the session and role themselves. An admin-token
    // request has no session cookie and must still reach its route handler.
    if (api || PUBLIC_PAGES.has(pathname)) return response;

    const target = request.nextUrl.clone();
    target.pathname = "/login";
    target.search = `?next=${encodeURIComponent(pathname + search)}`;
    return redirectWithCookies(target, response);
  }

  if (!api && (pathname === "/login" || pathname === "/signup")) {
    const target = request.nextUrl.clone();
    target.pathname = "/dashboard";
    target.search = "";
    return redirectWithCookies(target, response);
  }

  return response;
}
