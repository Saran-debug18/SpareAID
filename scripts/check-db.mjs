#!/usr/bin/env node
// SpareAid database connection test.
//
// Usage:
//   node scripts/check-db.mjs
//
// It loads `.env`, connects with DATABASE_URL (runtime, usually the Supabase
// pooler) and DIRECT_URL (migrations), runs a real query and reports what it
// finds. It never prints a password or a full connection string.
//
// Exit code 0 = every configured connection answered.
// Exit code 1 = a connection or a configuration check failed.

import { PrismaClient } from "@prisma/client";

try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional. Variables can come from the shell or the host.
}

const RESULTS = [];
let failed = false;

function maskUrl(value) {
  if (!value) return "(not set)";
  try {
    const url = new URL(value);
    if (url.password) url.password = "***";
    const params = url.searchParams.toString();
    return `${url.protocol}//${url.username ? `${url.username}:***@` : ""}${url.host}${url.pathname}${params ? `?${params}` : ""}`;
  } catch {
    return "(unparseable value)";
  }
}

function describeTarget(value) {
  try {
    const url = new URL(value);
    const port = url.port || "5432";
    return {
      host: url.hostname,
      port,
      database: url.pathname.replace(/^\//, "") || "(default)",
      pooled: port === "6543" || url.searchParams.get("pgbouncer") === "true",
      pgbouncer: url.searchParams.get("pgbouncer") === "true",
    };
  } catch {
    return { host: "?", port: "?", database: "?", pooled: false, pgbouncer: false };
  }
}

function pass(label, message) {
  RESULTS.push({ ok: true, label, message });
  console.log(`  OK   ${label}: ${message}`);
}

function fail(label, message, hint) {
  failed = true;
  RESULTS.push({ ok: false, label, message, hint });
  console.log(`  FAIL ${label}: ${message}`);
  if (hint) console.log(`       ${hint}`);
}

function hintFor(error) {
  const text = String(error?.message ?? "");
  if (/Environment variable not found|Invalid value for argument|must start with/.test(text)) {
    return "Check .env. Copy .env.example and fill in both URLs.";
  }
  if (/P1000|Authentication failed/i.test(text)) {
    return "Check the database password in .env. Do not post it in chat or commits.";
  }
  if (/P1001|Can't reach database server/i.test(text)) {
    return "Check the host, port and network, and that the Supabase project is not paused.";
  }
  if (/P1002|timed out/i.test(text)) {
    return "The server did not answer in time. Check the network and the Supabase project status.";
  }
  if (/P1017|Server has closed the connection/i.test(text)) {
    return "The connection closed. Use the pooler URL for DATABASE_URL and the direct URL for DIRECT_URL.";
  }
  if (/42P05|prepared statement .* already exists/i.test(text)) {
    return "The transaction pooler (port 6543) shares database connections. Add pgbouncer=true to DATABASE_URL. Do not use port 5432 for runtime.";
  }
  if (/P3018|P3009|migration/i.test(text)) {
    return "Check migration state with: npx prisma migrate status";
  }
  return "See docs/backend.md, section Troubleshooting.";
}

async function checkConnection(label, connectionString) {
  const target = describeTarget(connectionString);
  console.log(`\n${label}`);
  console.log(`  target: ${target.host}:${target.port}/${target.database}${target.pooled ? " (pooled)" : ""}`);
  console.log(`  url:    ${maskUrl(connectionString)}`);

  const db = new PrismaClient({ datasourceUrl: connectionString, log: [] });
  const startedAt = Date.now();

  try {
    const rows = await db.$queryRaw`
      SELECT current_database() AS database, current_user AS "user", version() AS version
    `;
    const latency = Date.now() - startedAt;
    const row = rows[0] ?? {};
    const version = String(row.version ?? "").split(" ").slice(0, 2).join(" ");
    pass(label, `connected in ${latency} ms (${version || "PostgreSQL"})`);

    const tables = await db.$queryRaw`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `;
    const names = tables.map((t) => t.table_name);
    const expected = [
      "AuditLog",
      "Holder",
      "InventoryItem",
      "Reservation",
      "SpareRequest",
      "User",
      "VerificationRequest",
    ];
    const missing = expected.filter((name) => !names.includes(name));

    if (missing.length === 0) {
      pass("schema", `all ${expected.length} SpareAid tables exist`);
    } else if (names.length === 0) {
      fail(
        "schema",
        "the database has no tables",
        "Apply the migration with: npx prisma migrate deploy",
      );
    } else {
      fail(
        "schema",
        `missing tables: ${missing.join(", ")}`,
        "Apply the migration with: npx prisma migrate deploy",
      );
    }

    if (names.includes("_prisma_migrations")) {
      const applied = await db.$queryRaw`
        SELECT migration_name, finished_at, rolled_back_at
        FROM "_prisma_migrations"
        ORDER BY started_at
      `;
      const done = applied.filter((m) => m.finished_at && !m.rolled_back_at);
      const pending = applied.filter((m) => !m.finished_at);
      pass(
        "migrations",
        `${done.length} applied, ${pending.length} unfinished${
          done.length > 0 ? ` (last: ${done[done.length - 1].migration_name})` : ""
        }`,
      );
    } else {
      console.log("  INFO migrations: _prisma_migrations does not exist yet.");
    }
  } catch (error) {
    const code =
      error?.errorCode ?? error?.code ?? error?.constructor?.name ?? "UNKNOWN";
    const lines = String(error?.message ?? error)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const message =
      lines.find((line) =>
        /can't reach|timed out|authentication|does not exist|closed|refused|certificate|password/i.test(
          line,
        ),
      ) ??
      lines.find((line) => !/^Invalid `prisma\./.test(line)) ??
      "connection failed";
    // Defensive: never echo a URL or a password from an error message.
    const safeMessage = message
      .replace(/postgres(ql)?:\/\/[^\s"']+/gi, "<hidden connection string>")
      .slice(0, 300);
    fail(label, `${code}: ${safeMessage}`, hintFor(error));
  } finally {
    await db.$disconnect().catch(() => {});
  }
}

async function main() {
  console.log("SpareAid database connection test");
  console.log("=================================");

  const databaseUrl = process.env.DATABASE_URL;
  const directUrl = process.env.DIRECT_URL;

  console.log(`\nconfiguration`);
  console.log(`  DATABASE_URL: ${databaseUrl ? "set" : "MISSING"}`);
  console.log(`  DIRECT_URL:   ${directUrl ? "set" : "missing"}`);

  if (!databaseUrl) {
    fail(
      "configuration",
      "DATABASE_URL is not set",
      "Copy .env.example to .env and fill in the Supabase connection strings.",
    );
    return;
  }

  for (const [label, value] of [
    ["DATABASE_URL", databaseUrl],
    ["DIRECT_URL", directUrl],
  ]) {
    if (!value) continue;
    if (!/^postgres(ql)?:\/\//.test(value)) {
      fail(`configuration ${label}`, "the value does not start with postgresql://", hintFor());
    }
  }

  const runtime = describeTarget(databaseUrl);
  if (runtime.port === "5432" && /supabase\.(co|com)$/.test(runtime.host)) {
    console.log(
      "  INFO DATABASE_URL uses the direct port. On Supabase, runtime should use the pooler (port 6543, pgbouncer=true).",
    );
  }
  if (runtime.port === "6543" && !runtime.pgbouncer) {
    fail(
      "configuration DATABASE_URL",
      "port 6543 is the transaction pooler, but pgbouncer=true is missing",
      "Add ?pgbouncer=true&connection_limit=1 to DATABASE_URL. Without it Prisma uses prepared statements and the pooler fails with 42P05.",
    );
  }
  if (!directUrl) {
    console.log(
      "  INFO DIRECT_URL is recommended for migrations. See docs/backend.md, section Supabase.",
    );
  }

  await checkConnection("runtime connection (DATABASE_URL)", databaseUrl);

  if (directUrl && directUrl !== databaseUrl) {
    await checkConnection("migration connection (DIRECT_URL)", directUrl);
  } else if (directUrl) {
    console.log("\nmigration connection (DIRECT_URL)\n  skipped: same value as DATABASE_URL");
  }

  console.log("\nsummary");
  console.log(`  ${failed ? "NOT READY" : "ready"}`);
  if (!failed) {
    console.log("  Next: npx prisma migrate deploy, then npm run test:api");
  }
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error("\nUnexpected failure:", error?.constructor?.name ?? "Error");
  console.error(String(error?.message ?? "").split("\n")[0]);
  process.exitCode = 1;
});
