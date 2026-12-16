import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { ensureProfileForAuthUser } from "~/lib/auth";
import { registerSchema } from "~/lib/validation/auth";

/**
 * POST /api/auth/register
 *
 * Creates a Supabase Auth user with email and password, then creates the
 * matching SpareAid User row as ENGINEER. Passwords never reach our database.
 *
 * Self-registration never chooses HOLDER or ADMIN. An administrator links a
 * holder to an account later through POST /api/admin/users.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validationFailure(error: {
  issues: { path: (string | number)[]; message: string }[];
}) {
  return apiFailure(
    422,
    "VALIDATION_ERROR",
    "The request contains invalid fields.",
    error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  );
}

export async function POST(request: Request) {
  try {
    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const parsed = registerSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const { email, password, name } = parsed.data;
    const db = getDb();

    const existing = await db.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    });
    if (existing) {
      return apiFailure(
        409,
        "CONFLICT",
        "An account with this email already exists. Sign in instead.",
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name } },
    });

    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes("already registered") || message.includes("already exists")) {
        return apiFailure(
          409,
          "CONFLICT",
          "An account with this email already exists. Sign in instead.",
        );
      }
      if (message.includes("password")) {
        return apiFailure(
          422,
          "VALIDATION_ERROR",
          "The password does not meet the sign-up rules. Use at least 8 characters with a letter and a number.",
        );
      }
      if (error.status === 429) {
        return apiFailure(
          429 as 400,
          "VALIDATION_ERROR",
          "Too many sign-up attempts. Wait a moment and try again.",
        );
      }
      console.error("[api/auth/register] sign-up failed:", error.status ?? "no status");
      return apiFailure(
        400,
        "VALIDATION_ERROR",
        "Sign-up was not accepted. Check the email address and try again.",
      );
    }

    const authUser = data.user;
    if (!authUser) {
      return apiFailure(
        503,
        "SERVICE_UNAVAILABLE",
        "The authentication service did not create an account. Try again.",
      );
    }

    // With email confirmation on, Supabase hides an existing address behind an
    // obfuscated user with no identities. Do not create a profile for it.
    const alreadyExists = Array.isArray(authUser.identities) && authUser.identities.length === 0;
    if (!alreadyExists) {
      await ensureProfileForAuthUser(authUser);
    }

    const signedIn = Boolean(data.session);

    return apiSuccess(
      {
        signedIn,
        requiresEmailConfirmation: !signedIn,
        message: signedIn
          ? "Account created. You are signed in."
          : "Account created. Check your email for the confirmation link, then sign in.",
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
