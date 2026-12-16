import { cookies } from "next/headers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { getSupabaseConfig, supabaseCookieOptions } from "./config.ts";

/**
 * Supabase Auth client bound to the request cookies.
 *
 * Server Components can only read cookies, so a token refresh that needs to
 * write a cookie is handled by `middleware.ts`. Route Handlers and Server
 * Actions can write the refreshed cookie through this adapter.
 *
 * Always call `auth.getUser()` before trusting a session. It asks Supabase
 * Auth to validate the token; `getSession()` reads the cookie without that
 * check and is not used for authorization here.
 */
export async function createSupabaseServerClient() {
  const { url, anonKey } = getSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookieOptions: supabaseCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component. Middleware refreshes the session.
        }
      },
    },
  });
}
