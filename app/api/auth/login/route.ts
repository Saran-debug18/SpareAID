import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { ensureProfileForAuthUser } from "~/lib/auth";
import { loginSchema } from "~/lib/validation/auth";

/**
 * POST /api/auth/login
 *
 * Verifies email and password with Supabase Auth. On success the session is
 * stored in secure cookies by the Supabase SSR cookie adapter. The response
 * carries only the public profile fields; tokens stay in cookies.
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

    const parsed = loginSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (error || !data.user) {
      const message = (error?.message ?? "").toLowerCase();
      if (message.includes("email not confirmed")) {
        return apiFailure(
          401,
          "UNAUTHORIZED",
          "Confirm your email address with the link in your inbox before signing in.",
        );
      }
      return apiFailure(401, "UNAUTHORIZED", "Email or password is incorrect.");
    }

    let profile;
    try {
      profile = await ensureProfileForAuthUser(data.user);
    } catch (profileError) {
      console.error(
        "[api/auth/login] profile link failed:",
        profileError instanceof Error ? profileError.message : "unknown",
      );
      await supabase.auth.signOut().catch(() => undefined);
      return apiFailure(
        403,
        "FORBIDDEN",
        "This sign-in identity cannot be linked to a SpareAid account. Contact an administrator.",
      );
    }

    return apiSuccess({
      user: {
        id: profile.id,
        email: profile.email,
        name: profile.name,
        role: profile.role,
        holder: profile.holder,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
