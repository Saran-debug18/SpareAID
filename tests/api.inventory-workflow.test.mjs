// Inventory and holder workflow integration test.
//
// These tests use a RUNNING SpareAid server and the REAL Supabase database.
// They create their own holders, stock records and a request, then remove the
// rows they created.
//
// Setup:
//   1. `.env` holds DATABASE_URL and DIRECT_URL.
//   2. `npm run dev` is running.
//   3. Run: TEST_BASE_URL=http://localhost:3000 npm run test:api:workflow
//
// Never point this at production data.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";

try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional. Variables can come from the shell.
}

const BASE_URL = (
  process.env.TEST_BASE_URL ??
  process.env.API_BASE_URL ??
  "http://localhost:3000"
).replace(/\/$/, "");

const RUN = Date.now().toString(36).toUpperCase();
const RUN_DIGITS = RUN.replace(/[^0-9]/g, "").padStart(4, "7").slice(-4);
const HOLDER_CODE_MAIN = `WF-${RUN_DIGITS}`;
const HOLDER_CODE_INACTIVE = `WI-${RUN_DIGITS}`;
const EMAIL = `workflow+${RUN.toLowerCase()}@spareaid.invalid`;

const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });

const created = {
  holderIds: [],
  holderCodes: [],
  inventoryIds: [],
  requestIds: [],
  userId: null,
};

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
  return { status: response.status, body, text };
}

await (async () => {
  try {
    const response = await fetch(`${BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(5000),
    });
    const body = await response.json().catch(() => null);
    if (!body || body.data?.service !== "spareaid-api") {
      console.error(`\n${BASE_URL}/api/health is not the SpareAid API. Set TEST_BASE_URL.\n`);
      process.exit(1);
    }
  } catch {
    console.error(`\nCannot reach ${BASE_URL}. Start the server with "npm run dev", then set TEST_BASE_URL to its port.\n`);
    process.exit(1);
  }
})();

before(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
  await db.$queryRaw`SELECT 1`;

  const active = await db.holder.create({
    data: {
      code: HOLDER_CODE_MAIN,
      name: "Workflow Test Holder",
      area: "Test estate",
      city: "Hamburg",
      country: "DE",
      active: true,
      contactEmail: "private-workflow@example.invalid",
      phone: "+49 40 111111",
      latitude: 53.55,
      longitude: 9.99,
    },
    select: { id: true },
  });
  created.holderIds.push(active.id);
  created.holderCodes.push(HOLDER_CODE_MAIN);

  const inactive = await db.holder.create({
    data: { code: HOLDER_CODE_INACTIVE, name: "Workflow Inactive Holder", active: false },
    select: { id: true },
  });
  created.holderIds.push(inactive.id);
  created.holderCodes.push(HOLDER_CODE_INACTIVE);

  const user = await db.user.upsert({
    where: { email: EMAIL },
    update: {},
    create: { email: EMAIL, name: "Workflow Test", role: "ENGINEER" },
    select: { id: true },
  });
  created.userId = user.id;
});

after(async () => {
  const entityIds = [...created.inventoryIds, ...created.requestIds, ...created.holderIds];
  if (entityIds.length > 0) {
    await db.auditLog.deleteMany({ where: { entityId: { in: entityIds } } });
  }
  if (created.requestIds.length > 0) {
    await db.reservation.deleteMany({ where: { requestId: { in: created.requestIds } } });
    await db.verificationRequest.deleteMany({ where: { requestId: { in: created.requestIds } } });
    await db.spareRequest.deleteMany({ where: { id: { in: created.requestIds } } });
  }
  if (created.inventoryIds.length > 0) {
    await db.inventoryItem.deleteMany({ where: { id: { in: created.inventoryIds } } });
  }
  if (created.holderIds.length > 0) {
    await db.holder.deleteMany({ where: { id: { in: created.holderIds } } });
  }
  if (created.userId) {
    await db.user.deleteMany({ where: { id: created.userId } });
  }
  await db.$disconnect();
});

let firstItemId = null;

describe("holder registration (POST /api/holders)", () => {
  it("refuses registration without a valid admin token config", async () => {
    // The dev server may or may not have ADMIN_TOKEN set. Either way:
    //  - no token header -> 401 (token configured) or 503 (not configured)
    //  - never 201 for an unauthenticated caller
    const res = await api("/api/holders", {
      method: "POST",
      body: JSON.stringify({ code: "ZZ-9999", name: "Unauthenticated Holder" }),
    });
    assert.ok([401, 503].includes(res.status), `expected 401 or 503, got ${res.status}: ${res.text}`);
    const check = await db.holder.findUnique({ where: { code: "ZZ-9999" } });
    assert.equal(check, null, "no holder may be created without the admin token");
  });

  it("lists holders without private fields", async () => {
    const res = await api("/api/holders");
    assert.equal(res.status, 200, res.text);
    assert.ok(Array.isArray(res.body.data));
    for (const field of ["contactName", "contactEmail", "phone", "latitude", "longitude", "notes"]) {
      assert.equal(res.text.includes(field), false, `${field} must not appear in the holder list`);
    }
    assert.equal(res.text.includes("private-workflow@example.invalid"), false);
  });

  it("registers a holder when ADMIN_TOKEN is set and matches", async (t) => {
    const token = process.env.ADMIN_TOKEN;
    if (!token || token.length < 16) {
      t.skip("ADMIN_TOKEN is not set on this test process; the 503 path is covered above");
      return;
    }
    const code = `WA-${RUN_DIGITS}`;
    const res = await api("/api/holders", {
      method: "POST",
      headers: { "x-admin-token": token },
      body: JSON.stringify({
        code,
        name: "Token Registered Holder",
        contactEmail: "token-private@example.invalid",
        country: "DE",
      }),
    });
    assert.equal(res.status, 201, res.text);
    created.holderIds.push(res.body.data.id);
    created.holderCodes.push(code);

    const audits = await db.auditLog.findMany({ where: { entityId: res.body.data.id } });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "holder.registered");

    // The created holder can take stock at once.
    const stock = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: code,
        designation: "6001-2RS",
        manufacturer: "Workflow Maker",
        condition: "NEW",
        recordedQuantity: 3,
        confirmedQuantity: 3,
        reservedQuantity: 0,
      }),
    });
    assert.equal(stock.status, 201, stock.text);
    created.inventoryIds.push(stock.body.data.id);
  });
});

describe("inventory create, list and filter", () => {
  it("creates an inventory record with dimensions and freshness", async () => {
    const res = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_CODE_MAIN,
        designation: "6205-2RS",
        manufacturer: "Workflow Maker",
        condition: "NEW",
        recordedQuantity: 6,
        confirmedQuantity: 6,
        reservedQuantity: 1,
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
        binLocation: "A-01-01",
      }),
    });
    assert.equal(res.status, 201, res.text);
    const item = res.body.data;
    firstItemId = item.id;
    created.inventoryIds.push(item.id);
    assert.equal(item.boreMm, 25);
    assert.equal(item.outerDiameterMm, 52);
    assert.equal(item.widthMm, 15);
    assert.equal(item.availableQuantity, 5);
    assert.equal(item.freshness.stale, true, "never checked means stale");
    assert.equal(item.freshness.confirmedAvailability, false);
    assert.equal(item.freshness.basis, "recorded quantity only");
    assert.equal(item.holder.code, HOLDER_CODE_MAIN);
  });

  it("lists and filters by holderCode and search, and never leaks private fields", async () => {
    const byHolder = await api(`/api/inventory?holderCode=${encodeURIComponent(HOLDER_CODE_MAIN)}&pageSize=100`);
    assert.equal(byHolder.status, 200, byHolder.text);
    assert.ok(byHolder.body.data.some((i) => i.id === firstItemId));

    const bySearch = await api(`/api/inventory?search=${encodeURIComponent("Workflow Maker")}&pageSize=100`);
    assert.equal(bySearch.status, 200, bySearch.text);
    assert.ok(bySearch.body.data.some((i) => i.id === firstItemId));

    const byCondition = await api(`/api/inventory?holderCode=${encodeURIComponent(HOLDER_CODE_MAIN)}&condition=USED&pageSize=100`);
    assert.equal(byCondition.status, 200, byCondition.text);
    assert.equal(byCondition.body.data.some((i) => i.id === firstItemId), false);

    for (const field of ["contactEmail", "contactName", "phone", "latitude", "longitude", "lastVerifiedBy"]) {
      assert.equal(byHolder.text.includes(field), false, `${field} must not be in the inventory response`);
    }
  });

  it("filters needsCheck=true to stale records only of this holder", async () => {
    const res = await api(`/api/inventory?holderCode=${encodeURIComponent(HOLDER_CODE_MAIN)}&needsCheck=true&pageSize=100`);
    assert.equal(res.status, 200, res.text);
    assert.ok(res.body.data.some((i) => i.id === firstItemId));
    for (const item of res.body.data) {
      assert.equal(item.freshness.stale, true);
    }
  });

  it("rejects invalid dimensions", async () => {
    for (const bad of [{ boreMm: 0 }, { widthMm: -5 }, { outerDiameterMm: 5001 }, { boreMm: 2.5 }]) {
      const res = await api("/api/inventory", {
        method: "POST",
        body: JSON.stringify({
          holderCode: HOLDER_CODE_MAIN,
          designation: "6205-2RS",
          manufacturer: "Bad Dims Maker",
          condition: "NEW",
          recordedQuantity: 1,
          confirmedQuantity: 1,
          reservedQuantity: 0,
          ...bad,
        }),
      });
      assert.equal(res.status, 422, `${JSON.stringify(bad)}: ${res.text}`);
    }
  });

  it("rejects invalid quantities", async () => {
    const neg = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_CODE_MAIN,
        designation: "6205-2RS",
        manufacturer: "Bad Qty Maker",
        recordedQuantity: -1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
      }),
    });
    assert.equal(neg.status, 422, neg.text);

    const tooReserved = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_CODE_MAIN,
        designation: "6305-2RS",
        manufacturer: "Bad Qty Maker",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 3,
      }),
    });
    assert.equal(tooReserved.status, 422, tooReserved.text);
  });

  it("rejects stock for a missing holder with 404", async () => {
    const res = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: "NO-0000",
        designation: "6205-2RS",
        manufacturer: "Nobody",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
      }),
    });
    assert.equal(res.status, 404, res.text);
    assert.equal(res.body.error.code, "NOT_FOUND");
  });

  it("rejects stock for an inactive holder with 409", async () => {
    const res = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_CODE_INACTIVE,
        designation: "6205-2RS",
        manufacturer: "Inactive Maker",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
      }),
    });
    assert.equal(res.status, 409, res.text);
  });
});

describe("inventory edit (PATCH /api/inventory/[id])", () => {
  it("updates quantity and condition, and writes audit rows", async () => {
    const res = await api(`/api/inventory/${firstItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 9, confirmedQuantity: 9, condition: "USED" }),
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.recordedQuantity, 9);
    assert.equal(res.body.data.confirmedQuantity, 9);
    assert.equal(res.body.data.condition, "USED");
    assert.equal(res.body.data.availableQuantity, 8);

    const row = await db.inventoryItem.findUnique({ where: { id: firstItemId } });
    assert.equal(row.recordedQuantity, 9);

    const audits = await db.auditLog.findMany({
      where: { entityId: firstItemId, action: "inventory.updated" },
    });
    assert.equal(audits.length, 1);
  });

  it("records a physical check and clears the stale mark", async () => {
    const res = await api(`/api/inventory/${firstItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ lastVerifiedAt: new Date().toISOString() }),
    });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.freshness.stale, false);
    assert.equal(res.body.data.freshness.confirmedAvailability, true);

    const audits = await db.auditLog.findMany({
      where: { entityId: firstItemId, action: "inventory.verified" },
    });
    assert.equal(audits.length, 1, "a physical check must be audited");
  });

  it("rejects reserved > confirmed against the merged record", async () => {
    // Stored: confirmed 9, reserved 1. Lowering confirmed to 0 must fail.
    const res = await api(`/api/inventory/${firstItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ confirmedQuantity: 0 }),
    });
    assert.equal(res.status, 422, res.text);
    const details = JSON.stringify(res.body.error.details ?? "");
    assert.ok(details.includes("reservedQuantity"), details);
  });

  it("rejects a negative quantity and a future verification date", async () => {
    const neg = await api(`/api/inventory/${firstItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: -3 }),
    });
    assert.equal(neg.status, 422, neg.text);

    const future = await api(`/api/inventory/${firstItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ lastVerifiedAt: new Date(Date.now() + 86400000).toISOString() }),
    });
    assert.equal(future.status, 422, future.text);
  });

  it("returns 404 for a missing record", async () => {
    const res = await api("/api/inventory/cdoesnotexist0000000000000", {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 1 }),
    });
    assert.equal(res.status, 404, res.text);
  });

  it("refuses an edit when the holder is inactive", async () => {
    const idle = await db.inventoryItem.create({
      data: {
        holderId: created.holderIds[1],
        designation: "6205-2RS",
        normalizedDesignation: "6205-2RS",
        manufacturer: "Inactive Maker",
        condition: "NEW",
        recordedQuantity: 2,
        confirmedQuantity: 2,
        reservedQuantity: 0,
      },
      select: { id: true },
    });
    created.inventoryIds.push(idle.id);

    const res = await api(`/api/inventory/${idle.id}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 5 }),
    });
    assert.equal(res.status, 409, res.text);
  });
});

describe("request creation with dimensions, then immediate matching", () => {
  it("stores dimensions on a request and returns them in the read-back", async () => {
    const res = await api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        manufacturer: "Workflow Maker",
        quantity: 2,
        urgency: "PLANNED_MAINTENANCE",
        requesterEmail: EMAIL,
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
      }),
    });
    assert.equal(res.status, 201, res.text);
    const req = res.body.data;
    created.requestIds.push(req.id);
    assert.equal(req.boreMm, 25);
    assert.equal(req.outerDiameterMm, 52);
    assert.equal(req.widthMm, 15);

    const read = await api(`/api/requests?designation=${encodeURIComponent("6205-2RS")}&pageSize=100`);
    assert.equal(read.status, 200, read.text);
    const found = read.body.data.find((r) => r.id === req.id);
    assert.ok(found, "the created request must be readable");
    assert.equal(found.widthMm, 15);
  });

  it("rejects invalid dimensions on the request", async () => {
    const res = await api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        quantity: 1,
        urgency: "STOCK_TOP_UP",
        requesterEmail: EMAIL,
        boreMm: 0,
      }),
    });
    assert.equal(res.status, 422, res.text);
  });

  it("matches immediately after creating the request and the stock record", async () => {
    const requestId = created.requestIds[0];
    const res = await api(`/api/requests/${requestId}/matches`);
    assert.equal(res.status, 200, res.text);
    const data = res.body.data;
    assert.equal(data.request.dimensions.boreMm, 25);
    assert.equal(data.request.dimensions.widthMm, 15);

    const all = [
      ...data.tiers.matches,
      ...data.tiers.pendingAcknowledgement,
      ...data.tiers.unverified,
      ...data.tiers.rejected,
    ];
    const candidate = all.find((c) => c.inventoryItemId === firstItemId);
    assert.ok(candidate, "the just-created stock record must be a candidate");
    assert.equal(candidate.tier, "T1", "same designation and dimensions, condition does not change the tier");
    assert.equal(candidate.freshness.confirmedAvailability, true, "physically checked just now");

    const reservations = await db.reservation.count({ where: { requestId } });
    assert.equal(reservations, 0, "matching must never reserve stock");
  });

  it("leaves dimensions null when not stated, and T1 is blocked", async () => {
    const res = await api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        quantity: 1,
        urgency: "STOCK_TOP_UP",
        requesterEmail: EMAIL,
      }),
    });
    assert.equal(res.status, 201, res.text);
    const req = res.body.data;
    created.requestIds.push(req.id);
    assert.equal(req.boreMm, null);

    const matches = await api(`/api/requests/${req.id}/matches`);
    assert.equal(matches.status, 200, matches.text);
    const t1 = matches.body.data.tiers.matches.filter((c) => c.tier === "T1");
    assert.equal(t1.length, 0, "a request without dimensions cannot reach T1");
  });
});
