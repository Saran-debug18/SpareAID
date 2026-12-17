/**
 * Supabase Auth configuration for server and browser code.
 *
 * Only the public project URL and the anon (publishable) key are used here.
 * The service-role key must never be imported into application code and is
 * never read by this module.
 */

export class SupabaseConfigError extends Error {
  constructor() {
    super(
      "Supabase Auth is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, then restart the server.",
    );
    this.name = "SupabaseConfigError";
  }
}

export type SupabaseConfig = {
  url: string;
  anonKey: string;
};

export function getSupabaseConfig(): SupabaseConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey || !url.startsWith("https://")) {
    throw new SupabaseConfigError();
  }

  return { url: url.replace(/\/$/, ""), anonKey };
}

/** Cookie options shared by the SSR clients. */
export function supabaseCookieOptions() {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };
}
