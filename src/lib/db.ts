import { PrismaClient } from "@prisma/client";
import { getEnv } from "./env.ts";

/**
 * Reusable Prisma client for server code.
 *
 * The client is created on first use, so a build or a page render without
 * database credentials does not crash. In development the instance is cached on
 * `globalThis` to survive hot reloads.
 *
 * Always call this from server-only code (route handlers, server actions).
 * Never import it into a client component.
 *
 * `DATABASE_URL` is the runtime connection. On Supabase it is the pooler URL
 * (port 6543, `pgbouncer=true`). Prisma Migrate uses `DIRECT_URL` instead.
 */

const globalForPrisma = globalThis as unknown as {
  spareaidPrisma?: PrismaClient;
};

function resolveRuntimeDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const isPgBouncer = parsed.searchParams.get("pgbouncer") === "true";
    const currentLimit = parsed.searchParams.get("connection_limit");
    if (isPgBouncer && (!currentLimit || currentLimit === "1")) {
      const requested = Number(process.env.PRISMA_CONNECTION_LIMIT ?? 10);
      const limit =
        Number.isFinite(requested) && requested >= 2 && requested <= 25
          ? Math.floor(requested)
          : 10;
      parsed.searchParams.set("connection_limit", String(limit));
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

function createClient(): PrismaClient {
  const env = getEnv();

  return new PrismaClient({
    datasourceUrl: resolveRuntimeDatabaseUrl(env.DATABASE_URL),
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const DEFAULT_TX_OPTIONS = {
  maxWait: 15_000,
  timeout: 15_000,
} as const;

export function getDb(): PrismaClient {
  if (!globalForPrisma.spareaidPrisma) {
    globalForPrisma.spareaidPrisma = createClient();
  }
  return globalForPrisma.spareaidPrisma;
}
