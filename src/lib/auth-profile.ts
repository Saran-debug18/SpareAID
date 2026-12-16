import type { PrismaClient, UserRole } from "@prisma/client";
import { getDb } from "./db.ts";

/**
 * Pure database profile mapping for authenticated Supabase Auth users.
 *
 * Kept free of Next.js runtime imports so Node integration tests can exercise
 * registration and profile linking directly alongside Next.js route handlers.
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

export const sessionUserSelect = {
  id: true,
  authUserId: true,
  email: true,
  name: true,
  role: true,
  holderId: true,
  holder: { select: { id: true, code: true, name: true, active: true } },
} as const;

export type AuthUserLike = {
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

export async function ensureProfileForAuthUser(
  authUser: AuthUserLike,
  dbClient?: PrismaClient,
): Promise<SessionUser> {
  const db = dbClient ?? getDb();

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
