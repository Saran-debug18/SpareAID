import type { PrismaClient } from "@prisma/client";

/**
 * Atomic PostgreSQL fixed-window rate limiter shared across serverless
 * instances without requiring an external cache cluster.
 */

export function getClientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

export function rateLimitMaxFromEnv(
  envName: string,
  fallback: number,
  bounds: { min?: number; max?: number } = {},
): number {
  const raw = process.env[envName];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const min = bounds.min ?? 1;
  const max = bounds.max ?? 10_000;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

export async function enforceRateLimit(
  db: PrismaClient,
  params: {
    scope: string;
    identifier: string;
    limit: number;
    windowMs: number;
    message?: string;
    now?: Date;
  },
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const now = params.now ?? new Date();
  const windowCutoff = new Date(now.getTime() - params.windowMs);
  const bucketKey = `${params.scope}:${params.identifier}`.slice(0, 180);

  const rows = await db.$queryRaw<{ count: number; windowStart: Date }[]>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart", "updatedAt")
    VALUES (${bucketKey}, 1, ${now}, ${now})
    ON CONFLICT ("key") DO UPDATE
    SET
      "count" = CASE
        WHEN "RateLimitBucket"."windowStart" <= ${windowCutoff} THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimitBucket"."windowStart" <= ${windowCutoff} THEN ${now}
        ELSE "RateLimitBucket"."windowStart"
      END,
      "updatedAt" = ${now}
    RETURNING "count", "windowStart"
  `;

  const row = rows[0];
  const currentCount = Number(row?.count ?? 1);
  if (currentCount <= params.limit) {
    return { ok: true };
  }

  const resetMs = row?.windowStart
    ? Math.max(1_000, new Date(row.windowStart).getTime() + params.windowMs - now.getTime())
    : params.windowMs;
  const retryAfterSec = Math.ceil(resetMs / 1000);

  const response = new Response(
    JSON.stringify({
      data: null,
      error: {
        code: "RATE_LIMITED",
        message:
          params.message ??
          "Too many requests in a short window. Please wait and try again.",
        details: { retryAfterSeconds: retryAfterSec },
      },
      meta: null,
    }),
    {
      status: 429,
      headers: {
        "content-type": "application/json",
        "retry-after": String(retryAfterSec),
      },
    },
  );
  return { ok: false, response };
}
