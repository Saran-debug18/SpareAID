import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { listHolderVerifications } from "~/lib/verification/queries";

/**
 * GET /api/verifications
 *
 * Current and past physical stock checks for the signed-in holder's own
 * holder. Another holder's records are never returned. Overdue pending checks
 * are marked TIMED_OUT before the list is built.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role !== "HOLDER") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only a holder account can list its physical stock checks.",
      );
    }
    if (!user.holderId) {
      return apiFailure(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      );
    }

    const db = getDb();
    const verificationRequests = await listHolderVerifications(db, user.holderId);
    return apiSuccess(verificationRequests);
  } catch (error) {
    return handleRouteError(error);
  }
}
