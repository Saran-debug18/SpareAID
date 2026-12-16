// SpareAid API integration test.
//
// LIVE environment: a running SpareAid server, real Supabase PostgreSQL and
// real Supabase Auth accounts. The holder and engineer sign in through the
// application's /api/auth/login route; nothing is mocked.
//
// Setup:
//   1. `.env` holds DATABASE_URL, DIRECT_URL, NEXT_PUBLIC_SUPABASE_URL,
//      NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.
//   2. `npm run db:migrate:deploy`
//   3. `npm run dev`
//   4. `TEST_BASE_URL=http://127.0.0.1:3000 npm run test:api`
//
// Never point these tests at production data. Every row and auth user created
// here is removed in the cleanup hook.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  BASE_URL,
  apiClient,
  cleanupIdentities,
  createIdentity,
} from "./helpers/auth.mjs";

const RUN = Date.now().toString(36).toUpperCase();
const HOLDER_CODE = `TST-${RUN}`;
const DESIGNATION = `TST-BRG-${RUN}`;
const REQUEST_DESIGNATION = `TST-REQ-${RUN}`;
const REQUESTER_EMAIL = `integration+${RUN.toLowerCase()}@spareaid.invalid`;
const HOLDER_EMAIL = `integration.holder+${RUN.toLowerCase()}@spareaid.invalid`;

const db = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL,
  log: [],
});

const created = {
  holderIds: [],
  holderCodes: [],
  inventoryIds: [],
  requestIds: [],
  userIds: [],
  authUserIds: [],
  auditEntityIds: [],
};

const anon = apiClient();
let holderApi;
let engineerApi;
let engineerUser;

async function assertServerReachable() {
  const url = `${BASE_URL}/api/health`;
  const howToPointElsewhere = [
    "Set TEST_BASE_URL to the port that Next.js printed, then run the tests again.",
    "  Git Bash / bash:  TEST_BASE_URL=http://localhost:59429 npm run test:api",
    '  PowerShell:       $env:TEST_BASE_URL="http://localhost:59429"; npm run test:api',
  ].join("\n");

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(5000) });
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
        "Start the server with: npm run dev",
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
        "Another program may hold this port.",
        howToPointElsewhere,
        "",
      ].join("\n"),
    );
    process.exit(1);
  }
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
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");
  }

  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    const cause =
      String(error?.message ?? "")
        .split("\n")
        .map((line) => line.trim())
        .find((line) =>
          /can't reach|authentication|does not exist|timed out|refused|password/i.test(line),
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
  created.holderIds.push(holder.id);
  created.holderCodes.push(HOLDER_CODE);

  const holderAccount = await createIdentity(db, {
    email: HOLDER_EMAIL,
    name: "Integration Holder",
    role: "HOLDER",
    holderId: holder.id,
  });
  created.userIds.push(holderAccount.user.id);
  created.authUserIds.push(holderAccount.authUser.id);
  holderApi = holderAccount.api;

  const engineer = await createIdentity(db, {
    email: REQUESTER_EMAIL,
    name: "Integration Engineer",
    role: "ENGINEER",
  });
  created.userIds.push(engineer.user.id);
  created.authUserIds.push(engineer.authUser.id);
  engineerApi = engineer.api;
  engineerUser = engineer.user;
});

after(async () => {
  await cleanupIdentities(db, created);
  await db.$disconnect();
});

describe("API integration (real server, real database, real Supabase Auth)", () => {
  let inventoryId = null;

  it("reports a healthy database", async () => {
    const res = await anon("/api/health");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.database.status, "connected");
  });

  it("rejects an unauthenticated inventory write", async () => {
    const res = await anon("/api/inventory", {
      method: "POST",
      body: JSON.stringify(inventoryBody()),
    });
    assert.equal(res.status, 401, JSON.stringify(res.body));
  });

  it("creates an inventory item and writes an audit row in the same transaction", async () => {
    const res = await holderApi("/api/inventory", {
      method: "POST",
      body: JSON.stringify(inventoryBody()),
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.error, null);
    const item = res.body.data;
    inventoryId = item.id;
    created.inventoryIds.push(item.id);

    assert.equal(item.designation, DESIGNATION);
    assert.equal(item.holderId, created.holderId);
    assert.equal(item.recordedQuantity, 10);
    assert.equal(item.confirmedQuantity, 8);
    assert.equal(item.reservedQuantity, 2);
    assert.equal(item.availableQuantity, 6);

    const audit = await db.auditLog.findMany({
      where: { entityType: "InventoryItem", entityId: item.id },
    });
    assert.equal(audit.length, 1, "exactly one audit row must exist for the create");
    assert.equal(audit[0].action, "inventory.created");
    assert.ok(audit[0].actorId, "the audit row records the acting holder account");
  });

  it("reads the created inventory item back as its holder", async () => {
    const res = await holderApi(
      `/api/inventory?holderCode=${encodeURIComponent(HOLDER_CODE)}&pageSize=100`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.error, null);

    const found = res.body.data.find((item) => item.id === inventoryId);
    assert.ok(found, "the created item must be returned by GET /api/inventory");
    assert.equal(found.availableQuantity, 6);
    assert.equal(found.holder.code, HOLDER_CODE);
  });

  it("rejects a duplicate inventory item and adds no audit row", async () => {
    const res = await holderApi("/api/inventory", {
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

  it("creates a spare request owned by the signed-in engineer", async () => {
    const res = await engineerApi("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: REQUEST_DESIGNATION,
        manufacturer: "SKF",
        quantity: 2,
        urgency: "STOCK_TOP_UP",
        machineLine: "Line 4",
      }),
    });

    assert.equal(res.status, 201, JSON.stringify(res.body));
    const request = res.body.data;
    created.requestIds.push(request.id);

    assert.match(request.reference, /^SR-[0-9A-F]{8}$/);
    assert.equal(request.status, "SOURCING");
    assert.equal(request.requester.id, engineerUser.id);
    assert.equal(request.requester.email, REQUESTER_EMAIL);

    const audit = await db.auditLog.findMany({
      where: { entityType: "SpareRequest", entityId: request.id },
    });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].action, "request.created");
    assert.equal(audit[0].actorId, engineerUser.id);
  });

  it("reads the created spare request back for its engineer", async () => {
    const res = await engineerApi(
      `/api/requests?requesterEmail=${encodeURIComponent(REQUESTER_EMAIL)}&pageSize=100`,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const found = res.body.data.find((request) => request.id === created.requestIds[0]);
    assert.ok(found, "the created request must be returned by GET /api/requests");
    assert.equal(found.designation, REQUEST_DESIGNATION);
  });

  it("returns 422 for an invalid body", async () => {
    const res = await holderApi("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        designation: "TST",
        manufacturer: "SKF",
        recordedQuantity: -1,
      }),
    });
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
  });
});
