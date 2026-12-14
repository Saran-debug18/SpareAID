// Wrapper for Prisma CLI commands.
//
// Prisma requires every datasource variable to be defined before it can even
// read the schema. DIRECT_URL is only needed for migrations, so this wrapper
// falls back to DATABASE_URL when DIRECT_URL is missing. That keeps
// `prisma generate` working on a build machine that has no direct connection.
//
// On Supabase, set DIRECT_URL to the direct host (port 5432). Migrations cannot
// run through the transaction pooler.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

try {
  process.loadEnvFile(".env");
} catch {
  // No .env file. Use the process environment.
}

if (!process.env.DIRECT_URL && process.env.DATABASE_URL) {
  process.env.DIRECT_URL = process.env.DATABASE_URL;
  console.log("[prisma] DIRECT_URL is not set. Using DATABASE_URL for this command.");
}

const prismaCli = fileURLToPath(
  new URL("../node_modules/prisma/build/index.js", import.meta.url),
);

const result = spawnSync(process.execPath, [prismaCli, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});

process.exit(result.status ?? 1);
