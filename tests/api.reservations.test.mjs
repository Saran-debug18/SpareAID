// Reservation system & concurrency safety integration tests.
//
// LIVE environment: a running SpareAid server, real Supabase PostgreSQL
// database, and real Supabase Auth users. Nothing is mocked.
//
// Run: TEST_BASE_URL=http://127.0.0.1:3000 npm run test:api:reservations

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
const RUN_DIGITS = RUN.replace(/[^0-9]/g, "").padStart(4, "7").slice(-4);
const TAG = RUN.toLowerCase();

const HOLDER_A_CODE = `RA-${RUN_DIGITS}`;
const HOLDER_B_CODE = `RB-${RUN_DIGITS}`;
const HOLDER_INACTIVE_CODE = `RI-${RUN_DIGITS}`;

const db = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL,
  log: [],
});

const created = {
  holderIds: [],
  inventoryIds: [],
  requestIds: [],
  userIds: [],
  authUserIds: [],
  auditEntityIds: [],
  reservationIds: [],
};

function trackIdentity(identity) {
  created.userIds.push(identity.user.id);
  created.authUserIds.push(identity.authUser.id);
  return identity;
}

const anon = apiClient();
let engineerA;
let engineerB;
let holderA;
let holderB;
let adminUser;

let holderAObj;
let holderBObj;
let inactiveHolderObj;

let itemT1Id;
let itemRaceId;
let itemT3Id;
let itemT4Id;
let itemRejectedId;
let itemInactiveId;

let reqAId;
let reqBId;
let reqT3Id;

await (async () => {
  try {
    const response = await fetch(`${BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(5000),
    });
    const body = await response.json().catch(() => null);
    if (!body || body.data?.service !== "spareaid-api") {
      console.error(`\n${BASE_URL}/api/health is not the SpareAid API.\n`);
      process.exit(1);
    }
  } catch {
    console.error(
      `\nCannot reach ${BASE_URL}. Start the server with "npm run dev" first.\n`,
    );
    process.exit(1);
  }
})();

before(async () => {
  holderAObj = await db.holder.create({
    data: { code: HOLDER_A_CODE, name: "Reservation Holder A", country: "DE", active: true },
    select: { id: true, code: true },
  });
  holderBObj = await db.holder.create({
    data: { code: HOLDER_B_CODE, name: "Reservation Holder B", country: "DE", active: true },
    select: { id: true, code: true },
  });
  inactiveHolderObj = await db.holder.create({
    data: { code: HOLDER_INACTIVE_CODE, name: "Reservation Inactive Holder", country: "DE", active: false },
    select: { id: true, code: true },
  });
  created.holderIds.push(holderAObj.id, holderBObj.id, inactiveHolderObj.id);

  engineerA = trackIdentity(
    await createIdentity(db, {
      email: `rsv.eng.a.${TAG}@spareaid.invalid`,
      name: "Reservation Engineer A",
      role: "ENGINEER",
    }),
  );
  engineerB = trackIdentity(
    await createIdentity(db, {
      email: `rsv.eng.b.${TAG}@spareaid.invalid`,
      name: "Reservation Engineer B",
      role: "ENGINEER",
    }),
  );
  holderA = trackIdentity(
    await createIdentity(db, {
      email: `rsv.holder.a.${TAG}@spareaid.invalid`,
      name: "Reservation Holder Account A",
      role: "HOLDER",
      holderId: holderAObj.id,
    }),
  );
  holderB = trackIdentity(
    await createIdentity(db, {
      email: `rsv.holder.b.${TAG}@spareaid.invalid`,
      name: "Reservation Holder Account B",
      role: "HOLDER",
      holderId: holderBObj.id,
    }),
  );
  adminUser = trackIdentity(
    await createIdentity(db, {
      email: `rsv.admin.${TAG}@spareaid.invalid`,
      name: "Reservation Admin",
      role: "ADMIN",
    }),
  );

  // Create inventory via Holder A API (never marked physically verified -> physicallyVerifiedQuantity is NULL)
  const t1Res = await holderA.api("/api/inventory", {
    method: "POST",
    body: JSON.stringify({
      holderCode: HOLDER_A_CODE,
      designation: "6205-2RS",
      manufacturer: "Nordwerk",
      condition: "NEW",
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
      recordedQuantity: 5,
      confirmedQuantity: 5,
      reservedQuantity: 0,
    }),
  });
  assert.equal(t1Res.status, 201, t1Res.text);
  itemT1Id = t1Res.body.data.id;
  created.inventoryIds.push(itemT1Id);
  assert.equal(t1Res.body.data.physicallyVerifiedQuantity, null);

  // Item at Holder B for 1-unit / concurrency competition tests
  const raceRes = await holderB.api("/api/inventory", {
    method: "POST",
    body: JSON.stringify({
      holderCode: HOLDER_B_CODE,
      designation: "6205-2RS",
      manufacturer: "Kestrel",
      condition: "NEW",
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
      recordedQuantity: 5,
      confirmedQuantity: 5,
      reservedQuantity: 0,
    }),
  });
  assert.equal(raceRes.status, 201, raceRes.text);
  itemRaceId = raceRes.body.data.id;
  created.inventoryIds.push(itemRaceId);

  // T3 qualified alternative (seal differs: ZZ vs 2RS)
  const t3Res = await holderA.api("/api/inventory", {
    method: "POST",
    body: JSON.stringify({
      holderCode: HOLDER_A_CODE,
      designation: "6205-ZZ",
      manufacturer: "Nordwerk",
      condition: "NEW",
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
      recordedQuantity: 4,
      confirmedQuantity: 4,
      reservedQuantity: 0,
    }),
  });
  assert.equal(t3Res.status, 201, t3Res.text);
  itemT3Id = t3Res.body.data.id;
  created.inventoryIds.push(itemT3Id);

  // T4 unverified candidate (missing widthMm)
  const t4Res = await holderA.api("/api/inventory", {
    method: "POST",
    body: JSON.stringify({
      holderCode: HOLDER_A_CODE,
      designation: "6205-2RS",
      manufacturer: "Unverified Maker",
      condition: "USED",
      boreMm: 25,
      outerDiameterMm: 52,
      recordedQuantity: 6,
      confirmedQuantity: 6,
      reservedQuantity: 0,
    }),
  });
  assert.equal(t4Res.status, 201, t4Res.text);
  itemT4Id = t4Res.body.data.id;
  created.inventoryIds.push(itemT4Id);

  // Rejected candidate (different base designation: 6305-2RS)
  const rejRes = await holderA.api("/api/inventory", {
    method: "POST",
    body: JSON.stringify({
      holderCode: HOLDER_A_CODE,
      designation: "6305-2RS",
      manufacturer: "Nordwerk",
      condition: "NEW",
      boreMm: 25,
      outerDiameterMm: 62,
      widthMm: 17,
      recordedQuantity: 6,
      confirmedQuantity: 6,
      reservedQuantity: 0,
    }),
  });
  assert.equal(rejRes.status, 201, rejRes.text);
  itemRejectedId = rejRes.body.data.id;
  created.inventoryIds.push(itemRejectedId);

  // Inactive holder item
  const inactiveItem = await db.inventoryItem.create({
    data: {
      holderId: inactiveHolderObj.id,
      designation: "6205-2RS",
      normalizedDesignation: "6205-2RS",
      manufacturer: "Inactive Maker",
      condition: "NEW",
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
      recordedQuantity: 5,
      confirmedQuantity: 5,
      reservedQuantity: 0,
    },
    select: { id: true },
  });
  itemInactiveId = inactiveItem.id;
  created.inventoryIds.push(itemInactiveId);

  // Requests for Engineer A and Engineer B
  for (const [eng, target] of [
    [engineerA, "A"],
    [engineerB, "B"],
    [engineerA, "T3"],
  ]) {
    const r = await eng.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        quantity: 2,
        urgency: "LINE_STOPPED",
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
      }),
    });
    assert.equal(r.status, 201, r.text);
    created.requestIds.push(r.body.data.id);
    if (target === "A") reqAId = r.body.data.id;
    if (target === "B") reqBId = r.body.data.id;
    if (target === "T3") reqT3Id = r.body.data.id;
  }
});

after(async () => {
  try {
    const resvs = await db.reservation.findMany({
      where: {
        OR: [
          { requestId: { in: created.requestIds } },
          { inventoryItemId: { in: created.inventoryIds } },
        ],
      },
      select: { id: true },
    });
    created.auditEntityIds.push(...resvs.map((r) => r.id));
    await db.reservation.deleteMany({
      where: { id: { in: resvs.map((r) => r.id) } },
    });
  } catch {}
  await cleanupIdentities(db, created);
  await db.$disconnect();
});

describe("1-2, 13-15. Reservation creation, eligibility, stock accounting, and Telegram independence", () => {
  it("creates a 30-minute reservation for an eligible T1 candidate and keeps reported stock distinct from physically verified", async () => {
    const res = await engineerA.api("/api/reservations", {
      method: "POST",
      headers: { "Idempotency-Key": `idem-create-${RUN}` },
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemT1Id,
        quantity: 2,
      }),
    });
    assert.equal(res.status, 201, res.text);
    const data = res.body.data;
    created.reservationIds.push(data.id);
    created.auditEntityIds.push(data.id);

    assert.equal(data.status, "ACTIVE");
    assert.equal(data.quantity, 2);
    assert.equal(data.holdMinutes, 30);
    assert.equal(data.matchTier, "T1");
    assert.equal(data.t3Acknowledged, false);
    assert.equal(data.physicallyVerifiedAtReservation, false);
    assert.equal(data.stockVerificationBasis, "HOLDER_REPORTED");
    assert.equal(data.inventoryItem.reportedQuantity, 5);
    assert.equal(data.inventoryItem.physicallyVerifiedQuantity, null);
    assert.equal(data.inventoryItem.reservedQuantity, 2);
    assert.equal(data.inventoryItem.remainingReservableQuantity, 3);

    const holdMs = new Date(data.expiresAt).getTime() - new Date(data.createdAt).getTime();
    assert.ok(Math.abs(holdMs - 30 * 60 * 1000) < 5000, "default hold is 30 minutes");

    const audits = await db.auditLog.findMany({
      where: { entityId: data.id, action: "reservation.created" },
    });
    assert.equal(audits.length, 1);
  });

  it("rejects insufficient stock without changing reservedQuantity", async () => {
    const res = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemT1Id,
        quantity: 4, // only 3 remaining
      }),
    });
    assert.equal(res.status, 409, res.text);

    const item = await db.inventoryItem.findUnique({ where: { id: itemT1Id } });
    assert.equal(item.reservedQuantity, 2);
  });

  it("blocks T4 unverified, rejected, and inactive-holder candidates", async () => {
    for (const badId of [itemT4Id, itemRejectedId, itemInactiveId]) {
      const res = await engineerA.api("/api/reservations", {
        method: "POST",
        body: JSON.stringify({
          requestId: reqAId,
          inventoryItemId: badId,
          quantity: 1,
        }),
      });
      assert.equal(res.status, 409, `expected 409 for ${badId}, got ${res.status}: ${res.text}`);
      const item = await db.inventoryItem.findUnique({ where: { id: badId } });
      assert.equal(item.reservedQuantity, 0);
    }
  });

  it("enforces T3 explicit acknowledgement and never marks acknowledged T3 as physically verified", async () => {
    const blocked = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqT3Id,
        inventoryItemId: itemT3Id,
        quantity: 1,
      }),
    });
    assert.equal(blocked.status, 409, blocked.text);
    assert.ok(blocked.body.error.message.includes("acknowledgement"));

    const ack = await engineerA.api(`/api/requests/${reqT3Id}/matches`, {
      method: "POST",
      body: JSON.stringify({ acknowledged: true, note: "Accept ZZ seal for test." }),
    });
    assert.equal(ack.status, 200, ack.text);

    const allowed = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqT3Id,
        inventoryItemId: itemT3Id,
        quantity: 1,
      }),
    });
    assert.equal(allowed.status, 201, allowed.text);
    created.reservationIds.push(allowed.body.data.id);
    created.auditEntityIds.push(allowed.body.data.id);

    assert.equal(allowed.body.data.matchTier, "T3");
    assert.equal(allowed.body.data.t3Acknowledged, true);
    assert.equal(
      allowed.body.data.physicallyVerifiedAtReservation,
      false,
      "T3 acknowledgement must never mark stock physically verified",
    );
    assert.equal(allowed.body.data.stockVerificationBasis, "HOLDER_REPORTED");
  });
});

describe("5, 8-10, 16-17. Idempotency, cancellation, duplicate cancel, and completion consistency", () => {
  it("handles duplicate submissions with the same Idempotency-Key safely", async () => {
    const key = `idem-dup-${RUN}`;
    const [r1, r2] = await Promise.all([
      engineerA.api("/api/reservations", {
        method: "POST",
        headers: { "Idempotency-Key": key },
        body: JSON.stringify({
          requestId: reqAId,
          inventoryItemId: itemT1Id,
          quantity: 1,
        }),
      }),
      engineerA.api("/api/reservations", {
        method: "POST",
        headers: { "Idempotency-Key": key },
        body: JSON.stringify({
          requestId: reqAId,
          inventoryItemId: itemT1Id,
          quantity: 1,
        }),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 201], `got statuses ${statuses}: ${r1.text} | ${r2.text}`);
    assert.equal(r1.body.data.id, r2.body.data.id);

    // A sequential replay also returns the exact same reservation
    const r3 = await engineerA.api("/api/reservations", {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemT1Id,
        quantity: 1,
      }),
    });
    assert.equal(r3.status, 200, r3.text);
    assert.equal(r3.body.data.id, r1.body.data.id);

    // Mismatched payload with the same Idempotency-Key is rejected
    const mismatch = await engineerA.api("/api/reservations", {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemT1Id,
        quantity: 2,
      }),
    });
    assert.equal(mismatch.status, 409, mismatch.text);

    // Only 1 additional pc was reserved (2 + 1 = 3 total on itemT1Id)
    const item = await db.inventoryItem.findUnique({ where: { id: itemT1Id } });
    assert.equal(item.reservedQuantity, 3);
  });

  it("prevents Holder PATCH from overwriting active reservation allocations", async () => {
    const res = await holderA.api(`/api/inventory/${itemT1Id}`, {
      method: "PATCH",
      body: JSON.stringify({ reservedQuantity: 0 }),
    });
    assert.equal(res.status, 409, res.text);
    const item = await db.inventoryItem.findUnique({ where: { id: itemT1Id } });
    assert.equal(item.reservedQuantity, 3);
  });

  it("cancels an active reservation, releases stock once, and rejects duplicate cancellation", async () => {
    const createRes = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemT1Id,
        quantity: 2,
      }),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const resvId = createRes.body.data.id;
    created.auditEntityIds.push(resvId);

    let item = await db.inventoryItem.findUnique({ where: { id: itemT1Id } });
    assert.equal(item.reservedQuantity, 5);

    const cancel1 = await engineerA.api(`/api/reservations/${resvId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ notes: "No longer needed" }),
    });
    assert.equal(cancel1.status, 200, cancel1.text);
    assert.equal(cancel1.body.data.status, "CANCELLED");
    assert.ok(cancel1.body.data.cancelledAt);
    assert.equal(cancel1.body.data.inventoryItem.reservedQuantity, 3);
    assert.equal(cancel1.body.data.inventoryItem.remainingReservableQuantity, 2);

    // Duplicate cancellation fails with 409 and does NOT release stock a second time
    const cancel2 = await engineerA.api(`/api/reservations/${resvId}/cancel`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert.equal(cancel2.status, 409, cancel2.text);

    item = await db.inventoryItem.findUnique({ where: { id: itemT1Id } });
    assert.equal(item.reservedQuantity, 3);
    assert.equal(item.confirmedQuantity, 5);
  });

  it("completes an active reservation through authorized holder workflow and keeps stock consistent", async () => {
    const createRes = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemT1Id,
        quantity: 2,
      }),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const resvId = createRes.body.data.id;
    created.auditEntityIds.push(resvId);

    // itemT1Id now has recorded=5, confirmed=5, reserved=5, remaining=0
    const completeRes = await holderA.api(`/api/reservations/${resvId}/complete`, {
      method: "POST",
      body: JSON.stringify({ notes: "Handed over at gate" }),
    });
    assert.equal(completeRes.status, 200, completeRes.text);
    assert.equal(completeRes.body.data.status, "COMPLETED");
    assert.ok(completeRes.body.data.completedAt);

    // Duplicate completion fails with 409
    const completeAgain = await holderA.api(`/api/reservations/${resvId}/complete`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert.equal(completeAgain.status, 409, completeAgain.text);

    const item = await db.inventoryItem.findUnique({ where: { id: itemT1Id } });
    assert.equal(item.recordedQuantity, 3);
    assert.equal(item.confirmedQuantity, 3);
    assert.equal(item.reservedQuantity, 3);
    assert.equal(item.confirmedQuantity - item.reservedQuantity, 0);
  });
});

describe("3-4, 6-7. Concurrency safety, final-unit race, and expiry stock release", () => {
  it("prevents overselling when multiple concurrent requests arrive simultaneously", async () => {
    // itemRaceId has confirmed=5, reserved=0. Fire 6 concurrent requests for 2 pcs each (12 requested vs 5 available).
    const requests = Array.from({ length: 6 }, (_, i) => {
      const eng = i % 2 === 0 ? engineerA : engineerB;
      const reqId = i % 2 === 0 ? reqAId : reqBId;
      return eng.api("/api/reservations", {
        method: "POST",
        body: JSON.stringify({
          requestId: reqId,
          inventoryItemId: itemRaceId,
          quantity: 2,
        }),
      });
    });

    const results = await Promise.all(requests);
    const succeeded = results.filter((r) => r.status === 201);
    const conflicted = results.filter((r) => r.status === 409);

    assert.equal(succeeded.length, 2, `expected exactly 2 successes, got ${succeeded.length}`);
    assert.equal(conflicted.length, 4, `expected 4 conflicts, got ${conflicted.length}`);
    for (const r of succeeded) {
      created.auditEntityIds.push(r.body.data.id);
    }

    const item = await db.inventoryItem.findUnique({ where: { id: itemRaceId } });
    assert.equal(item.reservedQuantity, 4);
    assert.equal(item.confirmedQuantity - item.reservedQuantity, 1);
  });

  it("allows only one engineer when two compete simultaneously for the final 1 unit", async () => {
    const [resA, resB] = await Promise.all([
      engineerA.api("/api/reservations", {
        method: "POST",
        body: JSON.stringify({
          requestId: reqAId,
          inventoryItemId: itemRaceId,
          quantity: 1,
        }),
      }),
      engineerB.api("/api/reservations", {
        method: "POST",
        body: JSON.stringify({
          requestId: reqBId,
          inventoryItemId: itemRaceId,
          quantity: 1,
        }),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409], `got ${resA.status} and ${resB.status}`);

    const winner = resA.status === 201 ? resA.body.data : resB.body.data;
    created.auditEntityIds.push(winner.id);

    const item = await db.inventoryItem.findUnique({ where: { id: itemRaceId } });
    assert.equal(item.reservedQuantity, 5);
    assert.equal(item.confirmedQuantity - item.reservedQuantity, 0);
  });

  it("expires overdue reservations automatically during allocation and releases stock exactly once", async () => {
    // Move all ACTIVE reservations on itemRaceId into the past to simulate 30 min elapsed
    const past = new Date(Date.now() - 60_000);
    await db.reservation.updateMany({
      where: { inventoryItemId: itemRaceId, status: "ACTIVE" },
      data: { expiresAt: past },
    });

    // Without opening the dashboard or calling a cron job, a new reservation expires the overdue holds transactionally!
    const nextRes = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemRaceId,
        quantity: 3,
      }),
    });
    assert.equal(nextRes.status, 201, nextRes.text);
    created.auditEntityIds.push(nextRes.body.data.id);

    const expiredRows = await db.reservation.findMany({
      where: { inventoryItemId: itemRaceId, status: "EXPIRED" },
    });
    assert.equal(expiredRows.length, 3);
    for (const row of expiredRows) {
      assert.ok(row.expiredAt);
      assert.ok(row.stockReleasedAt);
    }

    const item = await db.inventoryItem.findUnique({ where: { id: itemRaceId } });
    assert.equal(item.reservedQuantity, 3);

    // Calling supplementary expire endpoint again does not double-release anything
    const expireCall = await adminUser.api("/api/reservations/expire", {
      method: "POST",
    });
    assert.equal(expireCall.status, 200, expireCall.text);
    const itemAfter = await db.inventoryItem.findUnique({ where: { id: itemRaceId } });
    assert.equal(itemAfter.reservedQuantity, 3);
  });
});

describe("11-12. Authorization, body-spoofing protection, and cross-tenant isolation", () => {
  it("returns 401 for unauthenticated requests and 403 for cross-engineer / cross-holder access", async () => {
    assert.equal((await anon("/api/reservations")).status, 401);
    assert.equal(
      (
        await anon("/api/reservations", {
          method: "POST",
          body: JSON.stringify({ requestId: reqAId, inventoryItemId: itemRaceId, quantity: 1 }),
        })
      ).status,
      401,
    );

    // Rejects spoofed identity fields in body
    const spoofed = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemRaceId,
        quantity: 1,
        engineerId: engineerB.user.id,
      }),
    });
    assert.equal(spoofed.status, 422, spoofed.text);

    // Create a fresh reservation owned by Engineer A at Holder B
    const own = await engineerA.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqAId,
        inventoryItemId: itemRaceId,
        quantity: 1,
      }),
    });
    assert.equal(own.status, 201, own.text);
    const resvId = own.body.data.id;
    created.auditEntityIds.push(resvId);

    // Engineer B cannot reserve against Engineer A's request
    assert.equal(
      (
        await engineerB.api("/api/reservations", {
          method: "POST",
          body: JSON.stringify({
            requestId: reqAId,
            inventoryItemId: itemRaceId,
            quantity: 1,
          }),
        })
      ).status,
      403,
    );

    // Engineer B cannot read or cancel Engineer A's reservation
    assert.equal((await engineerB.api(`/api/reservations/${resvId}`)).status, 403);
    assert.equal(
      (await engineerB.api(`/api/reservations/${resvId}/cancel`, { method: "POST", body: "{}" }))
        .status,
      403,
    );

    // Engineer A cannot complete their own reservation (only Holder/Admin/Coordinator)
    assert.equal(
      (await engineerA.api(`/api/reservations/${resvId}/complete`, { method: "POST", body: "{}" }))
        .status,
      403,
    );

    // Holder A cannot read or complete Holder B's reservation
    assert.equal((await holderA.api(`/api/reservations/${resvId}`)).status, 403);
    assert.equal(
      (await holderA.api(`/api/reservations/${resvId}/complete`, { method: "POST", body: "{}" }))
        .status,
      403,
    );

    // Holder B CAN read it (without engineer email leaked) and cannot cancel it
    const holderRead = await holderB.api(`/api/reservations/${resvId}`);
    assert.equal(holderRead.status, 200, holderRead.text);
    assert.equal(holderRead.body.data.engineer.email, undefined);
    assert.equal(
      (await holderB.api(`/api/reservations/${resvId}/cancel`, { method: "POST", body: "{}" }))
        .status,
      403,
    );
  });
});
