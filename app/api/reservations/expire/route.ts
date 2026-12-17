import { timingSafeEqual } from "node:crypto";
import { requireAdmin } from "~/lib/admin-auth";
import { getDb } from "~/lib/db";
import { apiSuccess } from "~/lib/http";
import { expireOverdueReservations } from "~/lib/reservations/service";
import { handleRouteError } from "~/lib/route-error";

/**
 * /api/reservations/expire
 *
 * POST supplementary scheduled cleanup endpoint to expire overdue ACTIVE
 * reservations and release their stock allocations.
 *
 * Note: Transactional expiry inside stock allocation, cancellation,
 * completion, matching, and listing already ensures correctness even if nobody
 * opens the dashboard or if this cron endpoint is delayed.
 *
 * Authorization:
 *   - `Authorization: Bearer <CRON_SECRET>` (when CRON_SECRET is set, >= 16 chars)
 *   - OR `x-admin-token` / ADMIN session via `requireAdmin`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameToken(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return false;
  return sameToken(auth.slice("Bearer ".length), secret);
}

async function handleExpire(request: Request) {
  try {
    if (!hasValidCronSecret(request)) {
      const admin = await requireAdmin(request);
      if (!admin.ok) return admin.response;
    }

    const now = new Date();
    const db = getDb();
    const result = await expireOverdueReservations(db, {}, now);

    return apiSuccess({
      ...result,
      ranAt: now.toISOString(),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  return handleExpire(request);
}

export async function GET(request: Request) {
  return handleExpire(request);
}
