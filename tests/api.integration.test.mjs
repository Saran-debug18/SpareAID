// SpareAid API integration test.
//
// These tests talk to a RUNNING SpareAid server and a REAL PostgreSQL database.
// They prove reads, writes and audit log rows. They are not unit tests.
//
// Setup:
//   1. Set DATABASE_URL and DIRECT_URL in .env.
//   2. Apply the schema: npx prisma migrate deploy
//   3. Start the app:   npm run dev   (or npm run build && npm start)
//   4. Run:             npm run test:api
//
// The tests call http://localhost:3000 by default. If the server runs on
// another port, set TEST_BASE_URL first. `API_BASE_URL` is still read as an
// older name.
//
// Never point these tests at production data. The test creates a holder, one
// inventory item and one spare request, then removes the rows it created.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";

try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional. Variables can come from the shell.
}

const DEFAULT_BASE_URL = "http://localhost:3000";
const BASE_URL = (
  process.env.TEST_BASE_URL ??
  process.env.API_BASE_URL ??
  DEFAULT_BASE_URL
).replace(/\/$/, "");
const PROBE_TIMEOUT_MS = 5000;

const RUN = Date.now().toString(36).toUpperCase();
const HOLDER_CODE = `TST-${RUN}`;
const DESIGNATION = `TST-BRG-${RUN}`;
const REQUEST_DESIGNATION = `TST-REQ-${RUN}`;
const REQUESTER_EMAIL = `integration+${RUN.toLowerCase()}@spareaid.invalid`;

const user = process.env.DATABASE_URL
  ? {
      email: REQUESTER_EMAIL,
    }
  : null;

const db = process.env.DATABASE_URL
  ? new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] })
  : null;

const created = { inventoryIds: [], requestIds: [], holderId: null, userId: null };

/**
 * Stop before the first test when no server answers. Without this, every test
 * fails with its own fetch error and hides the real problem: the wrong port.
 */
async function assertServerReachable() {
  const url = `${BASE_URL}/api/health`;
  const howToPointElsewhere = [
    `Set TEST_BASE_URL to the port that Next.js printed, then run the tests again.`,
    `  Git Bash / bash:  TEST_BASE_URL=http://localhost:59429 npm run test:api`,
    `  PowerShell:       $env:TEST_BASE_URL="http://localhost:59429"; npm run test:api`,
  ].join("\n");

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
  } catch (error) {
    const reason =
      error?.cause?.code ?? error?.name ?? error?.message ?? "unknown reason";
    console.error(
      [
        "",
        `Cannot reach the SpareAid server at ${BASE_URL}`,
        `  probe:  GET ${url}`,
        `  reason: ${reason}`,
        "",
        "Next.js uses port 3000 by default. When that port is busy it starts on",
        "another port and prints the one it uses, for example 59429.",
        "",
        "Start the server with: npm run dev",
        "Then read the port from its output.",
        howToPointElsewhere,
        "",
      ].join("\n"),
    );
    process.exit(1);
  }

  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  const looksLikeSpareAid =
    body !== null &&
    body.data !== undefined &&
    typeof body.data === "object" &&
    body.data.service === "spareaid-api";

  if (!looksLikeSpareAid) {
    console.error(
      [
        "",
        `${BASE_URL} answered, but it is not the SpareAid API.`,
        `  probe:  GET ${url}`,
        `  status: ${response.status}`,
        `  body:   ${text.slice(0, 120) || "(empty)"}`,
        "",
        "Another program may hold this port.",
        howToPointElsewhere,
        "",
      ].join("\n"),
    );
    process.exit(1);
  }
}

async function api(path, init = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

function inventoryBody(overrides = {}) {
  return {
    holderCode: HOLDER_CODE,
    designation: DESIGNATION,
    manufacturer: "SKF",
    manufacturerPartNumber: "6206-2RS1",
    condition: "NEW",
    recordedQuantity: 10,
    confirmedQuantity: 8,
    reservedQuantity: 2,
    ...overrides,
  };
}

await assertServerReachable();

before(async () => {
  if (!db) throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");

  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    const cause =
      String(error?.message ?? "")
        .split("\n")
        .map((line) => line.trim())
        .find((line) =>
          /can't reach|authentication|does not exist|timed out|refused|password/i.test(
            line,
          ),
        ) ?? (error?.code ?? "unknown");
    throw new Error(
      `The database is not reachable or the schema is not applied. Run "npm run db:check" and "npm run db:migrate:deploy". Cause: ${cause}`,
    );
  }

  const holder = await db.holder.upsert({
    where: { code: HOLDER_CODE },
    update: { active: true },
    create: { code: HOLDER_CODE, name: "Integration Test Holder", country: "DE", active: true },
    select: { id: true },
  });
  created.holderId = holder.id;

  const requester = await db.user.upsert({
    where: { email: user.email },
    update: {},
    create: { email: user.email, name: "Integration Test", role: "ENGINEER" },
    select: { id: true },
  });
  created.userId = requester.id;
});

after(async () => {
  if (!db) return;

  const entityIds = [...created.inventoryIds, ...created.requestIds];
  if (entityIds.length > 0) {
    await db.auditLog.deleteMany({ where: { entityId: { in: entityIds } } });
  }
  if (created.requestIds.length > 0) {
    await db.spareRequest.deleteMany({ where: { id: { in: created.requestIds } } });
  }
  if (created.inventoryIds.length > 0) {
    await db.inventoryItem.deleteMany({ where: { id: { in: created.inventoryIds } } });
  }
  if (created.holderId) {
    await db.inventoryItem.deleteMany({ where: { holderId: created.holderId } });
    await db.holder.deleteMany({ where: { id: created.holderId } });
  }
  if (created.userId) {
    await db.user.deleteMany({ where: { id: created.userId } });
  }

  await db.$disconnect();
});

describe("API integration (real server, real database)", () => {
  let inventoryId = null;

  it("reports a healthy database", async () => {
    const res = await api("/api/health");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.database.status, "connected");
  });

  it("creates an inventory item and writes an audit row in the same transaction", async () => {
    const res = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify(inventoryBody()),
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.error, null);
    const item = res.body.data;
    inventoryId = item.id;
    created.inventoryIds.push(item.id);

    assert.equal(item.designation, DESIGNATION);
    assert.equal(item.recordedQuantity, 10);
    assert.equal(item.confirmedQuantity, 8);
    assert.equal(item.reservedQuantity, 2);
    assert.equal(item.availableQuantity, 6);

    const audit = await db.auditLog.findMany({
      where: { entityType: "InventoryItem", entityId: item.id },
    });
    assert.equal(audit.length, 1, "exactly one audit row must exist for the create");
    assert.equal(audit[0].action, "inventory.created");
  });

  it("reads the created inventory item back", async () => {
    const res = await api(`/api/inventory?holderCode=${encodeURIComponent(HOLDER_CODE)}&pageSize=100`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.error, null);

    const found = res.body.data.find((item) => item.id === inventoryId);
    assert.ok(found, "the created item must be returned by GET /api/inventory");
    assert.equal(found.availableQuantity, 6);
    assert.equal(found.holder.code, HOLDER_CODE);
  });

  it("rejects a duplicate inventory item and adds no audit row", async () => {
    const res = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify(inventoryBody()),
    });

    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal(res.body.error.code, "CONFLICT");

    const audit = await db.auditLog.count({
      where: { entityType: "InventoryItem", entityId: inventoryId },
    });
    assert.equal(audit, 1, "a failed write must not add an audit row");
  });

  it("creates a spare request and writes an audit row", async () => {
    const res = await api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: REQUEST_DESIGNATION,
        manufacturer: "SKF",
        quantity: 2,
        urgency: "STOCK_TOP_UP",
        machineLine: "Line 4",
        requesterEmail: REQUESTER_EMAIL,
      }),
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    const request = res.body.data;
    created.requestIds.push(request.id);

    assert.match(request.reference, /^SR-[0-9A-F]{8}$/);
    assert.equal(request.status, "SOURCING");
    assert.equal(request.requester.email, REQUESTER_EMAIL);

    const audit = await db.auditLog.findMany({
      where: { entityType: "SpareRequest", entityId: request.id },
    });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].action, "request.created");
    assert.equal(audit[0].actorId, created.userId);
  });

  it("reads the created spare request back", async () => {
    const res = await api(
      `/api/requests?requesterEmail=${encodeURIComponent(REQUESTER_EMAIL)}&pageSize=100`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const found = res.body.data.find((request) => request.id === created.requestIds[0]);
    assert.ok(found, "the created request must be returned by GET /api/requests");
    assert.equal(found.designation, REQUEST_DESIGNATION);
  });

  it("returns 422 for an invalid body", async () => {
    const res = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({ designation: "TST", manufacturer: "SKF" }),
    });
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
  });
});
