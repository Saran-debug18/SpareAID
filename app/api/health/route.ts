import { getDb } from "~/lib/db";
import { EnvValidationError } from "~/lib/env";
import { apiFailure, apiSuccess } from "~/lib/http";

/**
 * GET /api/health
 *
 * Reports process health and a real database round trip. Returns 503 when the
 * database is not reachable. No connection details are returned.
 *
 * Not production-ready: no authentication is required for this route.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const checkedAt = new Date().toISOString();
  const startedAt = Date.now();

  try {
    const db = getDb();
    await db.$queryRaw`SELECT 1`;

    return apiSuccess({
      service: "spareaid-api",
      status: "ok",
      checkedAt,
      environment: process.env.NODE_ENV ?? "unknown",
      database: {
        status: "connected",
        latencyMs: Date.now() - startedAt,
      },
    });
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error("[api/health] environment is not configured");
      return apiFailure(
        503,
        "SERVICE_UNAVAILABLE",
        "The API is not configured. Set DATABASE_URL, then restart the server.",
        {
          service: "spareaid-api",
          status: "unconfigured",
          checkedAt,
          database: { status: "not_configured" },
        },
      );
    }

    console.error(
      "[api/health] database check failed:",
      error instanceof Error ? error.name : "UnknownError",
    );

    return apiFailure(
      503,
      "SERVICE_UNAVAILABLE",
      "The API is running, but the database is not reachable.",
      {
        service: "spareaid-api",
        status: "degraded",
        checkedAt,
        database: { status: "unreachable" },
      },
    );
  }
}
