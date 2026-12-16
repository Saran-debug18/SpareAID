import type { PrismaClient } from "@prisma/client";
import { ensureProfileForAuthUser } from "./auth-profile.ts";
import type { ApiErrorCode } from "./http.ts";
import type { RegisterInput } from "./validation/auth.ts";

export type SupabaseSignUpClient = {
  auth: {
    signUp: (params: {
      email: string;
      password: string;
      options?: { data?: { name?: string } };
    }) => Promise<{
      data: {
        user: {
          id: string;
          email?: string | null;
          email_confirmed_at?: string | null;
          user_metadata?: Record<string, unknown> | null;
          identities?: unknown[] | null;
        } | null;
        session: unknown | null;
      };
      error: { message: string; status?: number } | null;
    }>;
  };
};

export type RegisterOutcome =
  | {
      ok: true;
      status: 201;
      data: {
        signedIn: boolean;
        requiresEmailConfirmation: boolean;
        message: string;
      };
    }
  | {
      ok: false;
      status: number;
      code: ApiErrorCode;
      message: string;
    };

/**
 * Register a new ENGINEER account through Supabase Auth and create its linked
 * SpareAid User profile in PostgreSQL.
 */
export async function registerEngineerWithClient(
  supabase: SupabaseSignUpClient,
  db: PrismaClient,
  input: RegisterInput,
): Promise<RegisterOutcome> {
  const { email, password, name } = input;

  const existing = await db.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing) {
    return {
      ok: false,
      status: 409,
      code: "CONFLICT",
      message: "An account with this email already exists. Sign in instead.",
    };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  });

  if (error) {
    const message = error.message.toLowerCase();
    if (
      message.includes("already registered") ||
      message.includes("already exists")
    ) {
      return {
        ok: false,
        status: 409,
        code: "CONFLICT",
        message: "An account with this email already exists. Sign in instead.",
      };
    }
    if (message.includes("password")) {
      return {
        ok: false,
        status: 422,
        code: "VALIDATION_ERROR",
        message:
          "The password does not meet the sign-up rules. Use at least 8 characters with a letter and a number.",
      };
    }
    if (error.status === 429) {
      return {
        ok: false,
        status: 429,
        code: "RATE_LIMITED",
        message: "Too many sign-up attempts. Wait a moment and try again.",
      };
    }
    console.error("[api/auth/register] sign-up failed:", error.status ?? "no status");
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Sign-up was not accepted. Check the email address and try again.",
    };
  }

  const authUser = data.user;
  if (!authUser) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "The authentication service did not create an account. Try again.",
    };
  }

  // With email confirmation on, Supabase hides an existing address behind an
  // obfuscated user with no identities. Do not create a profile for it.
  const alreadyExists =
    Array.isArray(authUser.identities) && authUser.identities.length === 0;
  if (!alreadyExists) {
    await ensureProfileForAuthUser(authUser, db);
  }

  const signedIn = Boolean(data.session);
  return {
    ok: true,
    status: 201,
    data: {
      signedIn,
      requiresEmailConfirmation: !signedIn,
      message: signedIn
        ? "Account created. You are signed in."
        : "Account created. Check your email for the confirmation link, then sign in.",
    },
  };
}
