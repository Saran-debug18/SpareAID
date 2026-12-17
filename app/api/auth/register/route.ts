import { registerEngineerWithClient } from "~/lib/auth-register";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { enforceRateLimit, getClientIp, rateLimitMaxFromEnv } from "~/lib/rate-limit";
import { handleRouteError } from "~/lib/route-error";
import { createSupabaseServerClient } from "~/lib/supabase/server";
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

    const db = getDb();
    const ipLimit = await enforceRateLimit(db, {
      scope: "auth:register:ip",
      identifier: getClientIp(request),
      limit: rateLimitMaxFromEnv("RATE_LIMIT_AUTH_REGISTER_MAX", 30),
      windowMs: 10 * 60_000,
      message: "Too many registration attempts from this address. Wait before trying again.",
    });
    if (!ipLimit.ok) return ipLimit.response;

    const supabase = await createSupabaseServerClient();
    const result = await registerEngineerWithClient(supabase, db, parsed.data);

    if (!result.ok) {
      return apiFailure(result.status, result.code, result.message);
    }

    return apiSuccess(result.data, { status: result.status });
  } catch (error) {
    return handleRouteError(error);
  }
}
