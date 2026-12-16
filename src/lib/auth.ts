import { cache } from "react";
import { redirect } from "next/navigation";
import type { UserRole } from "@prisma/client";
import {
  ensureProfileForAuthUser,
  type SessionUser,
} from "./auth-profile.ts";
import { apiFailure } from "./http.ts";
import { createSupabaseServerClient } from "./supabase/server.ts";

export { ensureProfileForAuthUser, type SessionUser };

/**
 * Session identity for the application.
 *
 * The Supabase Auth session is the only source of identity. The request body,
 * query string and headers are never used to decide who the caller is or which
 * holder they belong to.
 */

/**
 * Return the validated session user, or null when there is no valid session.
 *
 * Wrapped in React `cache()` so Server Components (AppLayout + active page)
 * share a single Supabase Auth + database profile lookup per HTTP request
 * without ever caching user identity across requests or accounts.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  return ensureProfileForAuthUser(data.user);
});

export type SessionResult =
  | { ok: true; user: SessionUser }
  | { ok: false; response: ReturnType<typeof apiFailure> };

/**
 * API guard. Returns 401 when there is no valid session and attaches the
 * SpareAid profile (role and holder) that the database holds for that account.
 */
export async function requireSession(): Promise<SessionResult> {
  let user: SessionUser | null = null;
  try {
    user = await getSessionUser();
  } catch (error) {
    if (error instanceof Error && error.name === "SupabaseConfigError") {
      return {
        ok: false,
        response: apiFailure(503, "SERVICE_UNAVAILABLE", error.message),
      };
    }
    throw error;
  }

  if (!user) {
    return {
      ok: false,
      response: apiFailure(401, "UNAUTHORIZED", "Sign in to use this API."),
    };
  }

  return { ok: true, user };
}

export function forbidden(message: string) {
  return apiFailure(403, "FORBIDDEN", message);
}

export function hasRole(role: UserRole, ...allowed: UserRole[]): boolean {
  return allowed.includes(role);
}

/** Server layout guard: send unauthenticated visitors to the login page. */
export async function requirePageUser(nextPath = "/dashboard"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  return user;
}

/** Role labels used in the console navigation. */
export const roleLabels: Record<string, string> = {
  ENGINEER: "Maintenance engineer",
  HOLDER: "Holder account",
  ADMIN: "Administrator",
  COORDINATOR: "Coordinator",
};
