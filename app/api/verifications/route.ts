import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { listScopedVerifications } from "~/lib/verification/queries";

/**
 * GET /api/verifications
 *
 * Role-scoped physical stock check queue backed by PostgreSQL VerificationRequest
 * and VerificationResponse records:
 *   - HOLDER: only checks belonging to the caller's linked holder.
 *   - ENGINEER: only checks belonging to the caller's own spare requests.
 *   - ADMIN / COORDINATOR: all verification checks.
 *
 * Overdue PENDING checks are marked TIMED_OUT before returning results.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role === "HOLDER" && !user.holderId) {
      return apiFailure(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      );
    }

    if (
      user.role !== "HOLDER" &&
      user.role !== "ENGINEER" &&
      user.role !== "ADMIN" &&
      user.role !== "COORDINATOR"
    ) {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Your role cannot access verification records.",
      );
    }

    const db = getDb();
    const verificationRequests = await listScopedVerifications(db, user);
    return apiSuccess(verificationRequests);
  } catch (error) {
    return handleRouteError(error);
  }
}
