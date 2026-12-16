import { redirect } from "next/navigation";
import type { UserRole } from "@prisma/client";
import { getDb } from "./db.ts";
import { apiFailure } from "./http.ts";
import { createSupabaseServerClient } from "./supabase/server.ts";

/**
 * Session identity for the application.
 *
 * The Supabase Auth session is the only source of identity. The request body,
 * query string and headers are never used to decide who the caller is or which
 * holder they belong to.
 */

export type SessionUser = {
  id: string;
  authUserId: string;
  email: string;
  name: string;
  role: UserRole;
  holderId: string | null;
  holder: {
    id: string;
    code: string;
    name: string;
    active: boolean;
  } | null;
};

const sessionUserSelect = {
  id: true,
  authUserId: true,
  email: true,
  name: true,
  role: true,
  holderId: true,
  holder: { select: { id: true, code: true, name: true, active: true } },
} as const;

type AuthUserLike = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

function profileName(authUser: AuthUserLike): string {
  const metaName = authUser.user_metadata?.name;
  if (typeof metaName === "string" && metaName.trim().length > 0) {
    return metaName.trim().slice(0, 160);
  }
  const email = (authUser.email ?? "").toLowerCase();
  return email.split("@")[0]?.slice(0, 160) || "SpareAid user";
}

/**
 * Find the SpareAid profile for an authenticated Supabase Auth user.
 *
 * A profile is created lazily as ENGINEER only when none exists, so an account
 * created directly in the Supabase dashboard still works. A legacy row with
 * the same email is linked only when Supabase has confirmed that email
 * address. Roles are never taken from user metadata.
 */
type SessionUserRow = {
  id: string;
  authUserId: string | null;
  email: string;
  name: string;
  role: UserRole;
  holderId: string | null;
  holder: { id: string; code: string; name: string; active: boolean } | null;
};

function toSessionUser(row: SessionUserRow): SessionUser {
  if (!row.authUserId) {
    throw new Error("The account profile has no linked Supabase Auth identity.");
  }
  return { ...row, authUserId: row.authUserId };
}

export async function ensureProfileForAuthUser(authUser: AuthUserLike): Promise<SessionUser> {
  const db = getDb();

  const existing = await db.user.findUnique({
    where: { authUserId: authUser.id },
    select: sessionUserSelect,
  });
  if (existing) return toSessionUser(existing);

  const email = (authUser.email ?? "").trim().toLowerCase();
  if (!email) {
    throw new Error("The Supabase Auth user has no email address.");
  }

  const legacy = await db.user.findUnique({
    where: { email },
    select: { id: true, authUserId: true, role: true, holderId: true },
  });

  if (legacy) {
    if (legacy.authUserId && legacy.authUserId !== authUser.id) {
      throw new Error("This email is already linked to another sign-in identity.");
    }
    if (!legacy.authUserId) {
      if (!authUser.email_confirmed_at) {
        throw new Error("Confirm the email address before linking this account.");
      }
      if (legacy.role === "HOLDER" && !legacy.holderId) {
        throw new Error("This HOLDER account has no holder linked.");
      }
      const linked = await db.user.update({
        where: { id: legacy.id },
        data: { authUserId: authUser.id },
        select: sessionUserSelect,
      });
      return toSessionUser(linked);
    }
  }

  const created = await db.user.upsert({
    where: { authUserId: authUser.id },
    update: {},
    create: {
      authUserId: authUser.id,
      email,
      name: profileName(authUser),
      role: "ENGINEER",
    },
    select: sessionUserSelect,
  });
  return toSessionUser(created);
}

/** Return the validated session user, or null when there is no valid session. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  return ensureProfileForAuthUser(data.user);
}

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
