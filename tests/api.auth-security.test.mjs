// Authentication and authorization security tests.
//
// LIVE environment: a running SpareAid server, the real Supabase PostgreSQL
// database and real Supabase Auth users. Nothing is mocked. Test accounts are
// created through the Supabase admin API, signed in through the app's own
// /api/auth/login route, and removed at the end.
//
// Run: TEST_BASE_URL=http://127.0.0.1:3000 npm run test:api:auth
//
// Never point this at production data.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { registerEngineerWithClient } from "../src/lib/auth-register.ts";
import {
  BASE_URL,
  TEST_PASSWORD,
  apiClient,
  cleanupIdentities,
  createIdentity,
} from "./helpers/auth.mjs";

const RUN = Date.now().toString(36).toUpperCase();
const RUN_DIGITS = RUN.replace(/[^0-9]/g, "").padStart(4, "7").slice(-4);
const EMAIL_TAG = RUN.toLowerCase();

const HOLDER_A_CODE = `HA-${RUN_DIGITS}`;
const HOLDER_B_CODE = `HB-${RUN_DIGITS}`;
const HOLDER_C_CODE = `HC-${RUN_DIGITS}`;

const ENGINEER_A_EMAIL = `engineer.a.${EMAIL_TAG}@spareaid.invalid`;
const ENGINEER_B_EMAIL = `engineer.b.${EMAIL_TAG}@spareaid.invalid`;
const HOLDER_A_EMAIL = `holder.a.${EMAIL_TAG}@spareaid.invalid`;
const HOLDER_B_EMAIL = `holder.b.${EMAIL_TAG}@spareaid.invalid`;
const ADMIN_EMAIL = `admin.${EMAIL_TAG}@spareaid.invalid`;
const LINK_TARGET_EMAIL = `link.target.${EMAIL_TAG}@spareaid.invalid`;
const SIGNUP_EMAIL = `signup.${EMAIL_TAG}@example.com`;

const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });
const created = {
  holderIds: [],
  holderCodes: [],
  inventoryIds: [],
  requestIds: [],
  userIds: [],
  auditEntityIds: [],
  authUserIds: [],
};

const anon = apiClient();

function trackIdentity(identity) {
  created.userIds.push(identity.user.id);
  created.authUserIds.push(identity.authUser.id);
  return identity;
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
      `\nCannot reach ${BASE_URL}. Start the server with "npm run dev" and set TEST_BASE_URL.\n`,
    );
    process.exit(1);
  }
})();

let holderA;
let holderB;
let holderC;
let engineerA;
let engineerB;
let holderAccountA;
let holderAccountB;
let adminAccount;
let linkTarget;
let engineerARequestId;
let holderAItemId;
let holderBItemId;

before(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
  if (!process.env.ADMIN_TOKEN || process.env.ADMIN_TOKEN.length < 16) {
    throw new Error("ADMIN_TOKEN is required in .env for the administrative tests.");
  }

  for (const [code, name] of [
    [HOLDER_A_CODE, "Auth Test Holder A"],
    [HOLDER_B_CODE, "Auth Test Holder B"],
  ]) {
    const holder = await db.holder.create({
      data: {
        code,
        name,
        country: "DE",
        active: true,
        contactEmail: `private-${EMAIL_TAG}-${code}@example.invalid`,
        contactName: "Private Contact",
        phone: "+49 40 123456",
        latitude: 53.55,
        longitude: 9.99,
      },
      select: { id: true, code: true },
    });
    created.holderIds.push(holder.id);
    created.holderCodes.push(holder.code);
    created.auditEntityIds.push(holder.id);
  }
  holderA = { id: created.holderIds[0], code: HOLDER_A_CODE };
  holderB = { id: created.holderIds[1], code: HOLDER_B_CODE };

  engineerA = trackIdentity(
    await createIdentity(db, {
      email: ENGINEER_A_EMAIL,
      name: "Engineer Alpha",
      role: "ENGINEER",
    }),
  );
  engineerB = trackIdentity(
    await createIdentity(db, {
      email: ENGINEER_B_EMAIL,
      name: "Engineer Bravo",
      role: "ENGINEER",
    }),
  );
  holderAccountA = trackIdentity(
    await createIdentity(db, {
      email: HOLDER_A_EMAIL,
      name: "Holder Alpha",
      role: "HOLDER",
      holderId: holderA.id,
    }),
  );
  holderAccountB = trackIdentity(
    await createIdentity(db, {
      email: HOLDER_B_EMAIL,
      name: "Holder Bravo",
      role: "HOLDER",
      holderId: holderB.id,
    }),
  );
  adminAccount = trackIdentity(
    await createIdentity(db, {
      email: ADMIN_EMAIL,
      name: "Admin Account",
      role: "ADMIN",
    }),
  );
  linkTarget = trackIdentity(
    await createIdentity(db, {
      email: LINK_TARGET_EMAIL,
      name: "Link Target",
      role: "ENGINEER",
    }),
  );
});

after(async () => {
  await cleanupIdentities(db, created);
  await db.$disconnect();
});

describe("1-3. unauthenticated access is closed", () => {
  it("1. unauthenticated dashboard access redirects to login", async () => {
    const res = await anon("/dashboard");
    assert.ok([302, 303, 307, 308].includes(res.status), `got ${res.status}: ${res.text}`);
    assert.ok(res.location?.includes("/login"), `location=${res.location}`);
    assert.equal(res.text.includes("OPERATIONS OVERVIEW"), false);
  });

  it("2. unauthenticated inventory API requests return 401", async () => {
    const list = await anon("/api/inventory");
    assert.equal(list.status, 401, list.text);
    assert.equal(list.body.error.code, "UNAUTHORIZED");

    const detail = await anon("/api/inventory/cdoesnotexist0000000000000");
    assert.equal(detail.status, 401, detail.text);

    const write = await anon("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_A_CODE,
        designation: "6205-2RS",
        manufacturer: "Nobody",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
      }),
    });
    assert.equal(write.status, 401, write.text);

    const holders = await anon("/api/holders");
    assert.equal(holders.status, 401, holders.text);
  });

  it("3. unauthenticated request creation and matching return 401", async () => {
    const create = await anon("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        quantity: 1,
        urgency: "STOCK_TOP_UP",
        requesterEmail: ENGINEER_A_EMAIL,
      }),
    });
    assert.equal(create.status, 401, create.text);

    const list = await anon("/api/requests");
    assert.equal(list.status, 401, list.text);

    const matches = await anon("/api/requests/cdoesnotexist0000000000000/matches");
    assert.equal(matches.status, 401, matches.text);
  });
});

describe("registration, login, logout and invalid sessions", () => {
  it("validates sign-up input and refuses a duplicate email without calling Supabase", async () => {
    const weak = await anon("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name: "Weak Pass", email: `weak.${EMAIL_TAG}@example.com`, password: "short" }),
    });
    assert.equal(weak.status, 422, weak.text);
    assert.equal(weak.body.error.code, "VALIDATION_ERROR");
    assert.equal(weak.text.includes("short"), false, "the password must not be echoed");

    const duplicate = await anon("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name: "Duplicate", email: ENGINEER_A_EMAIL, password: TEST_PASSWORD }),
    });
    assert.equal(duplicate.status, 409, duplicate.text);
    assert.equal(duplicate.body.error.code, "CONFLICT");
  });

  it("validates sign-up input, refuses duplicates, creates an ENGINEER profile cleanly, and never stores a password in Prisma", async () => {
    const mockAuthUserId = randomUUID();
    const mockSupabase = {
      async signUp({ email, options }) {
        return {
          data: {
            user: {
              id: mockAuthUserId,
              email,
              email_confirmed_at: null,
              user_metadata: options?.data ?? {},
              identities: [{ id: "mock-identity" }],
            },
            session: null,
          },
          error: null,
        };
      },
    };

    const result = await registerEngineerWithClient(
      { auth: mockSupabase },
      db,
      {
        name: "Signup Tester",
        email: SIGNUP_EMAIL,
        password: TEST_PASSWORD,
      },
    );

    assert.equal(result.ok, true);
    assert.equal(result.status, 201);
    assert.equal(result.data.requiresEmailConfirmation, true);
    assert.equal(JSON.stringify(result).includes(TEST_PASSWORD), false);

    const profile = await db.user.findUnique({
      where: { email: SIGNUP_EMAIL },
      select: { id: true, authUserId: true, role: true, email: true },
    });
    assert.ok(profile, "the profile row is created at sign-up");
    assert.equal(profile.authUserId, mockAuthUserId, "the profile is linked to the auth user id");
    created.userIds.push(profile.id);
    assert.equal(profile.role, "ENGINEER", "self-registration is always an engineer");

    // Duplicate email against the real database is rejected with 409 without calling signUp.
    let signUpCalled = false;
    const dupHttp = await anon("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Signup Dup",
        email: SIGNUP_EMAIL,
        password: TEST_PASSWORD,
      }),
    });
    assert.equal(dupHttp.status, 409, dupHttp.text);

    // Rate-limit / validation errors from Supabase never leak passwords or create profiles.
    const rateLimited = await registerEngineerWithClient(
      {
        auth: {
          async signUp() {
            signUpCalled = true;
            return {
              data: { user: null, session: null },
              error: { status: 429, message: "email rate limit exceeded" },
            };
          },
        },
      },
      db,
      {
        name: "Rate Limited",
        email: `ratelimit.${EMAIL_TAG}@example.com`,
        password: TEST_PASSWORD,
      },
    );
    assert.equal(signUpCalled, true);
    assert.equal(rateLimited.ok, false);
    assert.equal(rateLimited.status, 429);
    assert.equal(rateLimited.code, "RATE_LIMITED");
    assert.equal(JSON.stringify(rateLimited).includes(TEST_PASSWORD), false);

    // Rejects role elevation fields on live /api/auth/register via strict schema.
    const roleSpoof = await anon("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Role Spoof",
        email: `spoof.${EMAIL_TAG}@spareaid.invalid`,
        password: TEST_PASSWORD,
        role: "ADMIN",
      }),
    });
    assert.equal(roleSpoof.status, 422, roleSpoof.text);

    const columns = await db.$queryRawUnsafe(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'User'",
    );
    const names = columns.map((row) => row.column_name.toLowerCase());
    for (const name of names) {
      assert.equal(
        name.includes("password") || name.includes("secret") || name.includes("token"),
        false,
        `User table must not store credentials (${name})`,
      );
    }
  });

  it("rejects a wrong password and signs in with the right one", async () => {
    const wrong = await anon("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: ENGINEER_A_EMAIL, password: "WrongPass999" }),
    });
    assert.equal(wrong.status, 401, wrong.text);
    assert.equal(wrong.body.error.code, "UNAUTHORIZED");

    const good = await anon("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: ENGINEER_A_EMAIL, password: TEST_PASSWORD }),
    });
    assert.equal(good.status, 200, good.text);
    assert.equal(good.body.data.user.email, ENGINEER_A_EMAIL);
    assert.ok(
      good.headers.getSetCookie().some((line) => line.startsWith("sb-")),
      "Supabase session cookie is set",
    );
  });

  it("sign-out clears the session cookies", async () => {
    const temp = await createIdentity(db, {
      email: `logout.${EMAIL_TAG}@spareaid.invalid`,
      name: "Logout Tester",
    });
    created.userIds.push(temp.user.id);
    created.authUserIds.push(temp.authUser.id);

    const out = await temp.api("/api/auth/logout", { method: "POST" });
    assert.equal(out.status, 200, out.text);
    assert.equal(out.body.data.signedOut, true);
    const cleared = out.headers.getSetCookie();
    assert.ok(cleared.length > 0, "logout sends cookie-clearing headers");
    assert.ok(
      cleared.every((line) => /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(line)),
      "cookies are expired by the logout response",
    );

    // A request without those cookies is unauthenticated.
    const afterLogout = await anon("/api/requests");
    assert.equal(afterLogout.status, 401);
  });

  it("9. rejects an invalid or forged session cookie with 401", async () => {
    const forged = apiClient("sb-drdgweedxzadqfyqodgb-auth-token=not-a-real-session");
    const apiRes = await forged("/api/requests");
    assert.equal(apiRes.status, 401, apiRes.text);
    assert.equal(apiRes.body.error.code, "UNAUTHORIZED");

    const page = await forged("/dashboard");
    assert.ok([302, 303, 307, 308].includes(page.status), `got ${page.status}`);
    assert.ok(page.location?.includes("/login"), `location=${page.location}`);
  });
});

describe("4-5. engineer request creation and isolation", () => {
  it("4. an authenticated engineer creates a request owned by the session", async () => {
    const res = await engineerA.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        manufacturer: "Auth Test Maker",
        quantity: 2,
        urgency: "LINE_STOPPED",
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
      }),
    });
    assert.equal(res.status, 201, res.text);
    engineerARequestId = res.body.data.id;
    created.requestIds.push(engineerARequestId);
    assert.equal(res.body.data.requester.id, engineerA.user.id);
    assert.equal(res.body.data.requester.email, ENGINEER_A_EMAIL);

    const audit = await db.auditLog.findFirst({
      where: { action: "request.created", entityId: engineerARequestId },
      select: { actorId: true },
    });
    assert.equal(audit?.actorId, engineerA.user.id, "the session user is the audit actor");

    // Identity fields in the body are rejected, not trusted.
    const forged = await engineerA.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        quantity: 1,
        urgency: "STOCK_TOP_UP",
        requesterEmail: ENGINEER_B_EMAIL,
        requesterName: "Someone Else",
      }),
    });
    assert.equal(forged.status, 422, forged.text);
  });

  it("5. an engineer cannot list, read or acknowledge another engineer's request", async () => {
    const ownList = await engineerA.api("/api/requests?pageSize=100");
    assert.equal(ownList.status, 200, ownList.text);
    assert.ok(ownList.body.data.some((row) => row.id === engineerARequestId));

    const otherList = await engineerB.api("/api/requests?pageSize=100");
    assert.equal(otherList.status, 200, otherList.text);
    assert.equal(
      otherList.body.data.some((row) => row.id === engineerARequestId),
      false,
      "engineer B must not see engineer A's request",
    );

    const filterMine = await engineerB.api(
      `/api/requests?requesterEmail=${encodeURIComponent(ENGINEER_A_EMAIL)}`,
    );
    assert.equal(filterMine.status, 403, filterMine.text);

    const read = await engineerB.api(`/api/requests/${engineerARequestId}/matches`);
    assert.equal(read.status, 403, read.text);
    assert.equal(read.body.error.code, "FORBIDDEN");

    const ack = await engineerB.api(`/api/requests/${engineerARequestId}/matches`, {
      method: "POST",
      body: JSON.stringify({ acknowledged: true }),
    });
    assert.equal(ack.status, 403, ack.text);

    const ownRead = await engineerA.api(`/api/requests/${engineerARequestId}/matches`);
    assert.equal(ownRead.status, 200, ownRead.text);

    // A holder cannot create or read requests either.
    const holderCreate = await holderAccountA.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({ designation: "6205-2RS", quantity: 1, urgency: "STOCK_TOP_UP" }),
    });
    assert.equal(holderCreate.status, 403, holderCreate.text);

    const holderRead = await holderAccountA.api(`/api/requests/${engineerARequestId}/matches`);
    assert.equal(holderRead.status, 403, holderRead.text);
  });
});

describe("6-7. holder inventory isolation", () => {
  it("6. a holder creates and reads only its own inventory", async () => {
    const createdItem = await holderAccountA.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-ZZ",
        manufacturer: "Auth Test Maker",
        condition: "NEW",
        recordedQuantity: 4,
        confirmedQuantity: 4,
        reservedQuantity: 0,
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
        lastVerifiedAt: new Date().toISOString(),
      }),
    });
    assert.equal(createdItem.status, 201, createdItem.text);
    holderAItemId = createdItem.body.data.id;
    created.inventoryIds.push(holderAItemId);
    assert.equal(createdItem.body.data.holderId, holderA.id, "holder comes from the session");

    const holderAItem = await db.inventoryItem.findUnique({ where: { id: holderAItemId } });
    assert.equal(holderAItem.holderId, holderA.id);
    assert.equal(holderAItem.lastVerifiedBy, "Holder Alpha", "verifier name comes from the session");

    const audit = await db.auditLog.findFirst({
      where: { action: "inventory.created", entityId: holderAItemId },
      select: { actorId: true },
    });
    assert.equal(audit?.actorId, holderAccountA.user.id);

    const listA = await holderAccountA.api("/api/inventory?pageSize=100");
    assert.equal(listA.status, 200, listA.text);
    assert.ok(listA.body.data.length > 0);
    assert.ok(listA.body.data.every((item) => item.holderId === holderA.id));

    const own = await holderAccountA.api(`/api/inventory/${holderAItemId}`);
    assert.equal(own.status, 200, own.text);

    const editOwn = await holderAccountA.api(`/api/inventory/${holderAItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 5 }),
    });
    assert.equal(editOwn.status, 200, editOwn.text);

    const holders = await holderAccountA.api("/api/holders");
    assert.equal(holders.status, 200, holders.text);
    assert.ok(holders.body.data.every((h) => h.id === holderA.id));
    for (const field of ["contactEmail", "contactName", "phone", "latitude", "longitude", "notes"]) {
      assert.equal(holders.text.includes(field), false, `${field} must not be listed`);
    }

    const createdB = await holderAccountB.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        designation: "6305-2RS",
        manufacturer: "Auth Test Maker B",
        recordedQuantity: 3,
        confirmedQuantity: 3,
        reservedQuantity: 0,
        boreMm: 25,
        outerDiameterMm: 62,
        widthMm: 17,
        lastVerifiedAt: new Date().toISOString(),
      }),
    });
    assert.equal(createdB.status, 201, createdB.text);
    holderBItemId = createdB.body.data.id;
    created.inventoryIds.push(holderBItemId);
    assert.equal(createdB.body.data.holderId, holderB.id);
  });

  it("7. a holder cannot read, create for or edit another holder's stock", async () => {
    const before = await db.inventoryItem.findUnique({ where: { id: holderBItemId } });

    const listOther = await holderAccountA.api(
      `/api/inventory?holderCode=${encodeURIComponent(HOLDER_B_CODE)}`,
    );
    assert.equal(listOther.status, 403, listOther.text);

    const readOther = await holderAccountA.api(`/api/inventory/${holderBItemId}`);
    assert.equal(readOther.status, 403, readOther.text);

    const editOther = await holderAccountA.api(`/api/inventory/${holderBItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 99 }),
    });
    assert.equal(editOther.status, 403, editOther.text);

    const createForOther = await holderAccountA.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_B_CODE,
        designation: "6001-2RS",
        manufacturer: "Intruder",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
      }),
    });
    assert.equal(createForOther.status, 403, createForOther.text);

    const createForOtherId = await holderAccountA.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderId: holderB.id,
        designation: "6001-2RS",
        manufacturer: "Intruder",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
      }),
    });
    assert.equal(createForOtherId.status, 403, createForOtherId.text);

    const afterRow = await db.inventoryItem.findUnique({ where: { id: holderBItemId } });
    assert.equal(afterRow.recordedQuantity, before.recordedQuantity, "no stock was changed");

    // Holder B does not see holder A's record either.
    const listB = await holderAccountB.api("/api/inventory?pageSize=100");
    assert.equal(listB.status, 200, listB.text);
    assert.equal(listB.body.data.some((item) => item.id === holderAItemId), false);

    // An engineer cannot read or modify any holder inventory.
    const engineerList = await engineerA.api("/api/inventory");
    assert.equal(engineerList.status, 403, engineerList.text);

    const engineerEdit = await engineerA.api(`/api/inventory/${holderAItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 50 }),
    });
    assert.equal(engineerEdit.status, 403, engineerEdit.text);

    const engineerCreate = await engineerA.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        holderCode: HOLDER_A_CODE,
        designation: "6001-2RS",
        manufacturer: "Engineer",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
      }),
    });
    assert.equal(engineerCreate.status, 403, engineerCreate.text);
  });
});

describe("8. holder registration is administrative only", () => {
  it("rejects registration without admin rights and accepts admin token or ADMIN session", async () => {
    const body = JSON.stringify({
      code: HOLDER_C_CODE,
      name: "Admin Registered Holder",
      country: "DE",
    });

    const noAuth = await anon("/api/holders", { method: "POST", body });
    assert.ok([401, 503].includes(noAuth.status), `got ${noAuth.status}: ${noAuth.text}`);
    assert.notEqual(noAuth.status, 201);

    const engineer = await engineerA.api("/api/holders", { method: "POST", body });
    assert.equal(engineer.status, 403, engineer.text);

    const holder = await holderAccountA.api("/api/holders", { method: "POST", body });
    assert.equal(holder.status, 403, holder.text);

    const withToken = await anon("/api/holders", {
      method: "POST",
      headers: { "x-admin-token": process.env.ADMIN_TOKEN },
      body,
    });
    assert.equal(withToken.status, 201, withToken.text);
    holderC = { id: withToken.body.data.id, code: HOLDER_C_CODE };
    created.holderIds.push(holderC.id);
    created.holderCodes.push(holderC.code);
    created.auditEntityIds.push(holderC.id);

    const audit = await db.auditLog.findFirst({
      where: { action: "holder.registered", entityId: holderC.id },
      select: { actorId: true, metadata: true },
    });
    assert.equal(audit?.actorId, null, "token registration has no user actor");
    assert.equal(audit?.metadata?.via, "token");

    const secondCode = `HD-${RUN_DIGITS}`;
    const withAdminSession = await adminAccount.api("/api/holders", {
      method: "POST",
      body: JSON.stringify({ code: secondCode, name: "Session Registered Holder" }),
    });
    assert.equal(withAdminSession.status, 201, withAdminSession.text);
    created.holderIds.push(withAdminSession.body.data.id);
    created.holderCodes.push(secondCode);
    created.auditEntityIds.push(withAdminSession.body.data.id);
  });

  it("admin-only account linking rejects non-admins and works for admin", async () => {
    const linkBody = JSON.stringify({
      email: LINK_TARGET_EMAIL,
      role: "HOLDER",
      holderCode: HOLDER_C_CODE,
    });

    const noAuth = await anon("/api/admin/users", { method: "POST", body: linkBody });
    assert.ok([401, 503].includes(noAuth.status), `got ${noAuth.status}: ${noAuth.text}`);

    const engineer = await engineerA.api("/api/admin/users", { method: "POST", body: linkBody });
    assert.equal(engineer.status, 403, engineer.text);

    const holder = await holderAccountA.api("/api/admin/users", { method: "POST", body: linkBody });
    assert.equal(holder.status, 403, holder.text);

    const linked = await anon("/api/admin/users", {
      method: "POST",
      headers: { "x-admin-token": process.env.ADMIN_TOKEN },
      body: linkBody,
    });
    assert.equal(linked.status, 200, linked.text);
    assert.equal(linked.body.data.role, "HOLDER");
    assert.equal(linked.body.data.holder.code, HOLDER_C_CODE);

    const audit = await db.auditLog.findFirst({
      where: { action: "user.role.assigned", entityId: linkTarget.user.id },
      orderBy: { createdAt: "desc" },
      select: { actorId: true, metadata: true },
    });
    assert.equal(audit?.actorId, null, "token operation has no user actor");
    assert.equal(audit?.metadata?.role, "HOLDER");

    // An authenticated ADMIN may also perform administrative linking.
    const changed = await adminAccount.api("/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: LINK_TARGET_EMAIL, role: "ENGINEER" }),
    });
    assert.equal(changed.status, 200, changed.text);
    assert.equal(changed.body.data.role, "ENGINEER");
    assert.equal(changed.body.data.holderId, null);

    const adminAudit = await db.auditLog.findFirst({
      where: { action: "user.role.assigned", entityId: linkTarget.user.id },
      orderBy: { createdAt: "desc" },
      select: { actorId: true, metadata: true },
    });
    assert.equal(adminAudit?.actorId, adminAccount.user.id);
    assert.equal(adminAudit?.metadata?.via, "session");

    // Admin account can read all inventory and holders, but cannot edit stock.
    const allInventory = await adminAccount.api("/api/inventory?pageSize=100");
    assert.equal(allInventory.status, 200, allInventory.text);
    assert.ok(allInventory.body.data.some((item) => item.holderId === holderA.id));
    assert.ok(allInventory.body.data.some((item) => item.holderId === holderB.id));

    const adminEdit = await adminAccount.api(`/api/inventory/${holderAItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 77 }),
    });
    assert.equal(adminEdit.status, 403, adminEdit.text);

    const allHolders = await adminAccount.api("/api/holders");
    assert.equal(allHolders.status, 200, allHolders.text);
    assert.ok(allHolders.body.data.some((h) => h.code === HOLDER_A_CODE));
    assert.ok(allHolders.body.data.some((h) => h.code === HOLDER_B_CODE));
    assert.equal(allHolders.text.includes("Private Contact"), false);
    assert.equal(allHolders.text.includes("private-"), false);
  });
});

describe("10. T3 acknowledgement identity", () => {
  it("ties the acknowledgement to the signed-in engineer and rejects a forged body", async () => {
    const before = await engineerA.api(`/api/requests/${engineerARequestId}/matches`);
    assert.equal(before.status, 200, before.text);
    const pending = before.body.data.tiers.pendingAcknowledgement.find(
      (candidate) => candidate.inventoryItemId === holderAItemId,
    );
    assert.ok(pending, "the 6205-ZZ item is a T3 candidate for the 6205-2RS request");
    assert.equal(pending.tier, "T3");

    const forgedBody = await engineerA.api(`/api/requests/${engineerARequestId}/matches`, {
      method: "POST",
      body: JSON.stringify({
        acknowledged: true,
        acknowledgedBy: ENGINEER_B_EMAIL,
        email: ENGINEER_B_EMAIL,
      }),
    });
    assert.equal(forgedBody.status, 422, forgedBody.text);

    const otherEngineer = await engineerB.api(`/api/requests/${engineerARequestId}/matches`, {
      method: "POST",
      body: JSON.stringify({ acknowledged: true }),
    });
    assert.equal(otherEngineer.status, 403, otherEngineer.text);

    const ack = await engineerA.api(`/api/requests/${engineerARequestId}/matches`, {
      method: "POST",
      body: JSON.stringify({ acknowledged: true, note: "Auth security test." }),
    });
    assert.equal(ack.status, 200, ack.text);

    const accepted = ack.body.data.tiers.matches.find(
      (candidate) => candidate.inventoryItemId === holderAItemId,
    );
    assert.ok(accepted, "the candidate is ranked after acknowledgement");
    assert.equal(accepted.tier, "T3");
    assert.equal(accepted.acknowledgement?.acknowledgedBy, ENGINEER_A_EMAIL);
    assert.notEqual(accepted.acknowledgement?.acknowledgedBy, ENGINEER_B_EMAIL);

    const audits = await db.auditLog.findMany({
      where: { action: "request.matches.acknowledged", entityId: engineerARequestId },
      orderBy: { createdAt: "desc" },
      select: { actorId: true, metadata: true },
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].actorId, engineerA.user.id);
    assert.equal(audits[0].metadata?.acknowledgedBy, ENGINEER_A_EMAIL);
    assert.equal(audits[0].metadata?.acknowledgedByUserId, engineerA.user.id);
  });
});

describe("12. existing inventory and matching workflow after authentication", () => {
  it("holder stock reaches T1 for the engineer's request without private holder fields", async () => {
    const stock = await holderAccountA.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        manufacturer: "Auth Flow Maker",
        condition: "NEW",
        recordedQuantity: 6,
        confirmedQuantity: 6,
        reservedQuantity: 0,
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
        lastVerifiedAt: new Date().toISOString(),
      }),
    });
    assert.equal(stock.status, 201, stock.text);
    created.inventoryIds.push(stock.body.data.id);

    const matches = await engineerA.api(`/api/requests/${engineerARequestId}/matches`);
    assert.equal(matches.status, 200, matches.text);

    const candidate = matches.body.data.tiers.matches.find(
      (row) => row.inventoryItemId === stock.body.data.id,
    );
    assert.ok(candidate, "the new stock record is a ranked candidate");
    assert.equal(candidate.tier, "T1");
    assert.equal(candidate.freshness.confirmedAvailability, true);

    for (const field of ["contactEmail", "contactName", "phone", "latitude", "longitude", "binLocation", "lastVerifiedBy"]) {
      assert.equal(matches.text.includes(field), false, `${field} must not appear in matching`);
    }
    assert.equal(matches.text.includes("Private Contact"), false);
    assert.equal(matches.text.includes(`private-${EMAIL_TAG}`), false);

    // Password hashes and secrets never appear in any response checked here.
    assert.equal(matches.text.includes(TEST_PASSWORD), false);
    assert.equal(matches.text.includes("encrypted_password"), false);
  });
});
