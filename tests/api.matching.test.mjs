// Request-to-match API integration test.
//
// These tests use a RUNNING SpareAid server and the REAL Supabase database.
// They create a holder, one user, eight inventory records and three requests,
// then remove everything they created.
//
// Setup:
//   1. `.env` holds DATABASE_URL and DIRECT_URL.
//   2. `npm run db:migrate:deploy` has applied both migrations.
//   3. `npm run dev` is running (or `npm run build && npm start`).
//   4. Run: TEST_BASE_URL=http://localhost:3000 npm run test:api:matching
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
const HOLDER_CODE = `MT-${RUN}`.slice(0, 32);
const INACTIVE_HOLDER_CODE = `MI-${RUN}`.slice(0, 32);
const EMAIL = `matching+${RUN.toLowerCase()}@spareaid.invalid`;
const DAY = 24 * 60 * 60 * 1000;

const db = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL,
  log: [],
});

const created = {
  holderIds: [],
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

function candidateIds(data, tier) {
  return (data.tiers[tier] ?? []).map((candidate) => candidate.inventoryItemId);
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
    console.error(
      `\nCannot reach ${BASE_URL}. Start the server with "npm run dev", then set TEST_BASE_URL to its port.\n`,
    );
    process.exit(1);
  }
})();

before(async () => {
  const holder = await db.holder.create({
    data: {
      code: HOLDER_CODE,
      name: "Matching Test Holder",
      area: "Test estate",
      city: "Hamburg",
      country: "DE",
      active: true,
      contactEmail: "private-holder@example.invalid",
      phone: "+49 40 000000",
      latitude: 53.55,
      longitude: 9.99,
    },
    select: { id: true },
  });
  created.holderIds.push(holder.id);

  const inactiveHolder = await db.holder.create({
    data: {
      code: INACTIVE_HOLDER_CODE,
      name: "Inactive Matching Holder",
      active: false,
    },
    select: { id: true },
  });
  created.holderIds.push(inactiveHolder.id);

  const user = await db.user.upsert({
    where: { email: EMAIL },
    update: {},
    create: { email: EMAIL, name: "Matching Test", role: "ENGINEER" },
    select: { id: true },
  });
  created.userId = user.id;

  const verifiedYesterday = new Date(Date.now() - DAY);
  const verifiedLongAgo = new Date(Date.now() - 200 * DAY);

  const items = [
    {
      designation: "6205-2RS",
      manufacturer: "Nordwerk",
      condition: "NEW",
      confirmedQuantity: 5,
      reservedQuantity: 0,
      lastVerifiedAt: verifiedYesterday,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    {
      designation: "6205-2RS",
      manufacturer: "Nordwerk",
      condition: "USED",
      confirmedQuantity: 8,
      reservedQuantity: 0,
      lastVerifiedAt: verifiedLongAgo,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    {
      designation: "6205-2RS",
      manufacturer: "Nordwerk",
      condition: "REFURBISHED",
      confirmedQuantity: 2,
      reservedQuantity: 2,
      lastVerifiedAt: verifiedYesterday,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    {
      designation: "6205-2RS",
      manufacturer: "Kestrel Bearings",
      condition: "NEW",
      confirmedQuantity: 4,
      reservedQuantity: 0,
      lastVerifiedAt: verifiedYesterday,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: null,
    },
    {
      designation: "6205-ZZ",
      manufacturer: "Nordwerk",
      condition: "NEW",
      confirmedQuantity: 4,
      reservedQuantity: 0,
      lastVerifiedAt: verifiedYesterday,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    {
      designation: "6205-2RS-C3",
      manufacturer: "Nordwerk",
      condition: "NEW",
      confirmedQuantity: 6,
      reservedQuantity: 0,
      lastVerifiedAt: new Date(Date.now() - 2 * DAY),
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    {
      designation: "6205-2RS-QQ",
      manufacturer: "Nordwerk",
      condition: "NEW",
      confirmedQuantity: 3,
      reservedQuantity: 0,
      lastVerifiedAt: verifiedYesterday,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    {
      designation: "6305-2RS",
      manufacturer: "Nordwerk",
      condition: "NEW",
      confirmedQuantity: 7,
      reservedQuantity: 0,
      lastVerifiedAt: verifiedYesterday,
      boreMm: 25,
      outerDiameterMm: 62,
      widthMm: 17,
    },
  ];

  for (const item of items) {
    const row = await db.inventoryItem.create({
      data: {
        holderId: holder.id,
        designation: item.designation,
        normalizedDesignation: item.designation,
        manufacturer: item.manufacturer,
        condition: item.condition,
        recordedQuantity: item.confirmedQuantity,
        confirmedQuantity: item.confirmedQuantity,
        reservedQuantity: item.reservedQuantity,
        lastVerifiedAt: item.lastVerifiedAt,
        boreMm: item.boreMm,
        outerDiameterMm: item.outerDiameterMm,
        widthMm: item.widthMm,
      },
      select: { id: true, designation: true, condition: true },
    });
    created.inventoryIds.push(row.id);
  }

  // One record at an inactive holder. It must never appear in a result.
  const inactiveItem = await db.inventoryItem.create({
    data: {
      holderId: inactiveHolder.id,
      designation: "6205-2RS",
      normalizedDesignation: "6205-2RS",
      manufacturer: "Nordwerk",
      condition: "NEW",
      recordedQuantity: 9,
      confirmedQuantity: 9,
      reservedQuantity: 0,
      lastVerifiedAt: verifiedYesterday,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    select: { id: true },
  });
  created.inventoryIds.push(inactiveItem.id);

  for (const request of [
    {
      designation: "6205-2RS",
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    { designation: "6205-2RS" },
    {
      designation: "6001-2RS",
      boreMm: 12,
      outerDiameterMm: 28,
      widthMm: 8,
    },
  ]) {
    const row = await db.spareRequest.create({
      data: {
        reference: `SR-${RUN}${created.requestIds.length}`,
        requesterId: user.id,
        designation: request.designation,
        normalizedDesignation: request.designation,
        quantity: 4,
        urgency: "LINE_STOPPED",
        status: "SOURCING",
        boreMm: request.boreMm ?? null,
        outerDiameterMm: request.outerDiameterMm ?? null,
        widthMm: request.widthMm ?? null,
      },
      select: { id: true },
    });
    created.requestIds.push(row.id);
  }
});

after(async () => {
  const entityIds = [...created.requestIds, ...created.inventoryIds];
  if (entityIds.length > 0) {
    await db.auditLog.deleteMany({ where: { entityId: { in: entityIds } } });
  }
  if (created.requestIds.length > 0) {
    await db.reservation.deleteMany({
      where: { requestId: { in: created.requestIds } },
    });
    await db.verificationRequest.deleteMany({
      where: { requestId: { in: created.requestIds } },
    });
    await db.spareRequest.deleteMany({
      where: { id: { in: created.requestIds } },
    });
  }
  if (created.inventoryIds.length > 0) {
    await db.inventoryItem.deleteMany({
      where: { id: { in: created.inventoryIds } },
    });
  }
  if (created.holderIds.length > 0) {
    await db.holder.deleteMany({ where: { id: { in: created.holderIds } } });
  }
  if (created.userId) {
    await db.user.deleteMany({ where: { id: created.userId } });
  }
  await db.$disconnect();
});

describe("GET /api/requests/[id]/matches (real server, real database)", () => {
  it("returns T1, T3, T4 and rejected groups from live inventory", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`);
    assert.equal(res.status, 200, res.text);

    const data = res.body.data;
    assert.equal(data.ruleSetVersion, "MA-1.2");

    const t1 = data.tiers.matches.filter((candidate) => candidate.tier === "T1");
    assert.ok(t1.length >= 1, "at least one exact candidate");
    assert.ok(
      t1.every((candidate) => candidate.rank !== null),
      "every T1 candidate is ranked",
    );

    const pendingSeal = data.tiers.pendingAcknowledgement.find(
      (candidate) => candidate.designation === "6205-ZZ",
    );
    assert.ok(pendingSeal, "6205-ZZ is a qualified alternative");
    assert.equal(pendingSeal.tier, "T3");
    assert.equal(pendingSeal.rank, null);
    assert.equal(pendingSeal.requiresAcknowledgement, true);

    const pendingClearance = data.tiers.pendingAcknowledgement.find(
      (candidate) => candidate.designation === "6205-2RS-C3",
    );
    assert.ok(pendingClearance, "C3 clearance is a qualified alternative");

    const unknownSuffix = data.tiers.unverified.find(
      (candidate) => candidate.designation === "6205-2RS-QQ",
    );
    assert.ok(unknownSuffix, "unknown suffix is unverified");
    assert.equal(unknownSuffix.reason.code, "UNVERIFIED_UNKNOWN_SUFFIX");
    assert.equal(unknownSuffix.rank, null);

    const missingWidth = data.tiers.unverified.find(
      (candidate) =>
        candidate.designation === "6205-2RS" &&
        candidate.missing.includes("Width (mm)"),
    );
    assert.ok(missingWidth, "a record without width stays unverified");
    assert.equal(missingWidth.reason.code, "UNVERIFIED_MISSING_ATTRIBUTES");

    const rejected = data.tiers.rejected.find(
      (candidate) => candidate.designation === "6305-2RS",
    );
    assert.ok(rejected, "6305-2RS is rejected");
    assert.equal(rejected.reason.code, "BASE_DESIGNATION_MISMATCH");
  });

  it("excludes unavailable stock and inactive holders", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`);
    const data = res.body.data;
    const all = [
      ...candidateIds(data, "matches"),
      ...candidateIds(data, "pendingAcknowledgement"),
      ...candidateIds(data, "unverified"),
      ...candidateIds(data, "rejected"),
    ];

    const rows = await db.inventoryItem.findMany({
      where: { id: { in: created.inventoryIds } },
      select: { id: true, confirmedQuantity: true, reservedQuantity: true, holderId: true },
    });

    for (const row of rows) {
      if (row.holderId === created.holderIds[1]) {
        assert.equal(all.includes(row.id), false, "inactive holder item must be absent");
      }
      if (row.confirmedQuantity - row.reservedQuantity <= 0) {
        assert.equal(all.includes(row.id), false, "unavailable item must be absent");
      }
    }

    assert.ok(data.counts.excludedUnavailable >= 1);
    assert.ok(data.counts.excludedInactiveHolder >= 1);
  });

  it("marks stale inventory as unconfirmed but still shows it", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`);
    const data = res.body.data;
    const staleCandidate = data.tiers.matches.find(
      (candidate) => candidate.designation === "6205-2RS" && candidate.freshness.stale,
    );

    assert.ok(staleCandidate, "a stale record is shown");
    assert.equal(staleCandidate.freshness.confirmedAvailability, false);
    assert.ok(staleCandidate.freshness.ageDays >= 199);
    assert.equal(staleCandidate.tier, "T1");
    assert.equal(data.policy.staleAfterDays, 90);
  });

  it("exposes provenance for every compared value", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`);
    const candidate = res.body.data.tiers.matches.find(
      (entry) => entry.tier === "T1",
    );
    const byLabel = new Map(candidate.provenance.map((row) => [row.label, row.state]));

    assert.equal(byLabel.get("Seal / shield"), "stated");
    assert.equal(byLabel.get("Clearance"), "convention");
    assert.equal(byLabel.get("Cage"), "convention");
    assert.ok(["stated", "derived"].includes(byLabel.get("Bore (mm)")));
    assert.equal(byLabel.get("Outer diameter (mm)"), "stated");
  });

  it("never returns holder contact details, coordinates or bin location", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`);

    for (const field of [
      "contactEmail",
      "contactName",
      "phone",
      "latitude",
      "longitude",
      "binLocation",
      "lastVerifiedBy",
    ]) {
      assert.equal(res.text.includes(field), false, `${field} must not be in the response`);
    }
    assert.equal(res.text.includes("private-holder@example.invalid"), false);
  });

  it("rejects an invalid request id with 422", async () => {
    const res = await api(`/api/requests/${encodeURIComponent("bad id!")}/matches`);
    assert.equal(res.status, 422, res.text);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
  });

  it("returns 404 for a well-formed request id that does not exist", async () => {
    const res = await api("/api/requests/cdoesnotexist0000000000000/matches");
    assert.equal(res.status, 404, res.text);
    assert.equal(res.body.error.code, "NOT_FOUND");
  });

  it("rejects an invalid staleAfterDays query", async () => {
    const res = await api(
      `/api/requests/${created.requestIds[0]}/matches?staleAfterDays=0`,
    );
    assert.equal(res.status, 422, res.text);
  });

  it("does not create audit rows or reservations on a read", async () => {
    const before = await db.auditLog.count({
      where: { entityId: { in: created.requestIds } },
    });
    const reservationsBefore = await db.reservation.count({
      where: { requestId: { in: created.requestIds } },
    });

    await api(`/api/requests/${created.requestIds[0]}/matches`);

    const afterCount = await db.auditLog.count({
      where: { entityId: { in: created.requestIds } },
    });
    const reservationsAfter = await db.reservation.count({
      where: { requestId: { in: created.requestIds } },
    });

    assert.equal(afterCount, before);
    assert.equal(reservationsAfter, reservationsBefore);
  });

  it("shows no ranked match when the request states no dimensions", async () => {
    const res = await api(`/api/requests/${created.requestIds[1]}/matches`);
    const data = res.body.data;

    assert.equal(res.status, 200, res.text);
    assert.equal(data.request.dimensions.outerDiameterMm, null);
    assert.equal(
      data.tiers.matches.length,
      0,
      "missing request dimensions block T1 to T3",
    );
  });
});

describe("POST /api/requests/[id]/matches (acknowledgement)", () => {
  it("rejects a body without acknowledged: true", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`, {
      method: "POST",
      body: JSON.stringify({ acknowledged: false }),
    });
    assert.equal(res.status, 422, res.text);
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
  });

  it("accepts T3 with an explicit acknowledgement and writes an audit row", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`, {
      method: "POST",
      body: JSON.stringify({ acknowledged: true, note: "Integration test acceptance." }),
    });
    assert.equal(res.status, 200, res.text);

    const data = res.body.data;
    const accepted = data.tiers.matches.filter((candidate) => candidate.tier === "T3");
    assert.ok(accepted.length >= 2, "the seal and clearance alternatives are ranked");
    assert.ok(accepted.every((candidate) => candidate.rank !== null));
    assert.equal(data.tiers.pendingAcknowledgement.length, 0);
    assert.equal(
      accepted[0].acknowledgement?.acknowledgedBy,
      EMAIL,
      "the acknowledging engineer is recorded",
    );

    const audits = await db.auditLog.findMany({
      where: {
        action: "request.matches.acknowledged",
        entityId: created.requestIds[0],
      },
    });
    assert.equal(audits.length, 1, "exactly one acknowledgement audit row");
  });

  it("keeps the accepted T3 on a later read", async () => {
    const res = await api(`/api/requests/${created.requestIds[0]}/matches`);
    assert.equal(res.status, 200, res.text);

    const accepted = res.body.data.tiers.matches.filter(
      (candidate) => candidate.tier === "T3",
    );
    assert.ok(accepted.length >= 2, "the stored acknowledgement still ranks T3");
    assert.equal(res.body.data.tiers.pendingAcknowledgement.length, 0);
    assert.equal(accepted[0].acknowledgement?.acknowledgedBy, EMAIL);
  });

  it("does not reserve stock", async () => {
    const reservations = await db.reservation.count({
      where: { requestId: { in: created.requestIds } },
    });
    assert.equal(reservations, 0);

    const items = await db.inventoryItem.findMany({
      where: { id: { in: created.inventoryIds } },
      select: { reservedQuantity: true, confirmedQuantity: true },
    });
    for (const item of items) {
      assert.equal(item.reservedQuantity <= item.confirmedQuantity, true);
    }
  });
});

describe("dimension capture through the existing write routes", () => {
  it("stores optional dimensions on a spare request", async () => {
    const res = await api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        quantity: 2,
        urgency: "STOCK_TOP_UP",
        requesterEmail: EMAIL,
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
      }),
    });

    assert.equal(res.status, 201, res.text);
    created.requestIds.push(res.body.data.id);
    assert.equal(res.body.data.boreMm, 25);
    assert.equal(res.body.data.outerDiameterMm, 52);
    assert.equal(res.body.data.widthMm, 15);
  });

  it("stores optional dimensions on an inventory item", async () => {
    const res = await api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_CODE,
        designation: "6205-2RS",
        manufacturer: "Dimension Test Maker",
        condition: "NEW",
        recordedQuantity: 2,
        confirmedQuantity: 2,
        reservedQuantity: 0,
        lastVerifiedAt: new Date().toISOString(),
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
      }),
    });

    assert.equal(res.status, 201, res.text);
    created.inventoryIds.push(res.body.data.id);
    assert.equal(res.body.data.boreMm, 25);
    assert.equal(res.body.data.widthMm, 15);
  });
});
