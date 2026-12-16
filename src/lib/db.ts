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

function createClient(): PrismaClient {
  const env = getEnv();

  return new PrismaClient({
    datasourceUrl: env.DATABASE_URL,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export function getDb(): PrismaClient {
  if (!globalForPrisma.spareaidPrisma) {
    globalForPrisma.spareaidPrisma = createClient();
  }
  return globalForPrisma.spareaidPrisma;
}
