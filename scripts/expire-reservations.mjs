#!/usr/bin/env node
// Supplementary standalone reservation expiry runner.
//
// Usage (cron / systemd / scheduled worker):
//   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/expire-reservations.mjs
//
// Reuses the canonical transactional expiry service (`expireOverdueReservations`)
// so stock release, SpareRequest status transitions, and audit logs stay 100% consistent.

import { getDb } from "../src/lib/db.ts";
import { expireOverdueReservations } from "../src/lib/reservations/service.ts";

try {
  process.loadEnvFile(".env");
} catch {
  // Environment variables may come from the host process.
}

const db = getDb();

async function main() {
  const now = new Date();
  const result = await expireOverdueReservations(db, {}, now);
  console.log(JSON.stringify({ ...result, ranAt: now.toISOString() }));
}

main()
  .catch((error) => {
    console.error("Failed to expire reservations:", error?.message ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
