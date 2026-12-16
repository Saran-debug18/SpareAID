import { z } from "zod";
import { requireSession } from "~/lib/auth";
import { listScopedActivity } from "~/lib/console/queries";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import { paginationSchema } from "~/lib/validation/common";

/**
 * GET /api/activity
 *
 * Role-scoped chronological audit/activity feed backed by PostgreSQL AuditLog.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const activityQuerySchema = paginationSchema.extend({
  group: z
    .enum(["all", "verification", "reservations", "requests", "inventory"])
    .default("all"),
});

export async function GET(request: Request) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const parsed = activityQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (!parsed.success) {
      return apiFailure(
        422,
        "VALIDATION_ERROR",
        "The request contains invalid query parameters.",
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }

    const db = getDb();
    const result = await listScopedActivity(db, auth.user, parsed.data);
    return apiSuccess(result.items, { meta: result.meta });
  } catch (error) {
    return handleRouteError(error);
  }
}
