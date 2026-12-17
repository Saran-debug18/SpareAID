import { apiSuccess, verifySameOriginCookieWrite } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { createSupabaseServerClient } from "~/lib/supabase/server";

/**
 * POST /api/auth/logout
 *
 * Ends the Supabase Auth session and clears the session cookies.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const csrfError = verifySameOriginCookieWrite(request);
    if (csrfError) return csrfError;

    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut({ scope: "local" });
    return apiSuccess({ signedOut: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
