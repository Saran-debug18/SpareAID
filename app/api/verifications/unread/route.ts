import { requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiSuccess } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { countUnreadVerifications } from "~/lib/verification/service";

/**
 * GET /api/verifications/unread
 *
 * Returns unread verification message and thread counts for the signed-in user.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const db = getDb();
    const counts = await countUnreadVerifications(db, {
      id: user.id,
      role: user.role,
      holderId: user.holderId,
    });

    return apiSuccess(counts);
  } catch (error) {
    return handleRouteError(error);
  }
}
