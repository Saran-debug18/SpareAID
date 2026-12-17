/**
 * Production blocker remediation & security regression tests:
 *  - Phase 1: Supabase RLS + PostgREST anon lockdown
 *  - Phase 3: Inventory PATCH invariants + expiry GET/cron auth
 *  - Phase 4: XLSX ZIP-bomb protection, Groq bounded retries, stale/resumable imports & retry API
 *  - Phase 5: Security headers, HttpOnly cookies, CSRF Origin/Content-Type, JSON limit & rate limiting
 *  - Phase 6: Indexed matching candidate selection past 200 items + connection_limit safety
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import { extractRowsWithGroqWithRetry } from "../src/lib/groq/client.ts";
import { storedFromGroqRow } from "../src/lib/groq/schema.ts";
import {
  inspectXlsxZipContainer,
  ImportFileError,
} from "../src/lib/import/parse-spreadsheet.ts";
import {
  processImportBatch,
  recoverStaleImportBatch,
} from "../src/lib/import/processing-service.ts";
import { createPrismaMatchRepository } from "../src/lib/matching-service/prisma-repository.ts";
import { createMatchService } from "../src/lib/matching-service/service.ts";
import { enforceRateLimit } from "../src/lib/rate-limit.ts";
import { supabaseCookieOptions } from "../src/lib/supabase/config.ts";
import {
  apiClient,
  BASE_URL,
  cleanupIdentities,
  createIdentity,
  signIn,
  // @ts-expect-error untyped mjs test helper
} from "./helpers/auth.mjs";

try {
  process.loadEnvFile(".env");
} catch {}

const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });
const RUN = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const RUN_NUM = String(Date.now()).slice(-4);

const created = {
  userIds: [] as string[],
  authUserIds: [] as string[],
  holderIds: [] as string[],
  holderCodes: [] as string[],
  inventoryIds: [] as string[],
  requestIds: [] as string[],
  batchIds: [] as string[],
  rateKeys: [] as string[],
  auditEntityIds: [] as string[],
};

let holderId = "";
let eng: Awaited<ReturnType<typeof createIdentity>>;
let hold: Awaited<ReturnType<typeof createIdentity>>;

/** Construct a minimal synthetic ZIP central directory buffer to test ZIP bomb rejection without decompressing gigabytes. */
function makeSyntheticZipCentralDir(entries: {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
}[]): Buffer {
  const entryBufs: Buffer[] = [];
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const hdr = Buffer.alloc(46 + nameBuf.length);
    hdr.writeUInt32LE(0x02014b50, 0); // PK\x01\x02
    hdr.writeUInt32LE(e.compressedSize >>> 0, 20);
    hdr.writeUInt32LE(e.uncompressedSize >>> 0, 24);
    hdr.writeUInt16LE(nameBuf.length, 28);
    nameBuf.copy(hdr, 46);
    entryBufs.push(hdr);
  }
  const cdBuf = Buffer.concat(entryBufs);
  const cdOffset = 4; // right after dummy local header PK\x03\x04
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // PK\x05\x06
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  const prefix = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  return Buffer.concat([prefix, cdBuf, eocd]);
}

before(async () => {
  const h = await db.holder.create({
    data: { code: `PH-${RUN_NUM}`.slice(0, 32), name: "Hardening Test Holder", active: true },
  });
  holderId = h.id;
  created.holderIds.push(h.id);
  created.auditEntityIds.push(h.id);

  eng = await createIdentity(db, {
    email: `hardening.eng.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Hardening Engineer",
    role: "ENGINEER",
  });
  hold = await createIdentity(db, {
    email: `hardening.hold.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Hardening Holder",
    role: "HOLDER",
    holderId,
  });
  created.userIds.push(eng.user.id, hold.user.id);
  created.authUserIds.push(eng.authUser.id, hold.authUser.id);
});

after(async () => {
  if (created.rateKeys.length > 0) {
    await db.rateLimitBucket.deleteMany({ where: { key: { in: created.rateKeys } } }).catch(() => {});
  }
  await db.rateLimitBucket
    .deleteMany({
      where: {
        OR: [
          { key: { contains: eng?.user?.id ?? "none" } },
          { key: { contains: hold?.user?.id ?? "none" } },
          { key: { contains: "ratelimit.probe." } },
        ],
      },
    })
    .catch(() => {});
  if (created.batchIds.length > 0) {
    await db.inventoryImportBatch
      .deleteMany({ where: { id: { in: created.batchIds } } })
      .catch(() => {});
  }
  await cleanupIdentities(db, created);
  await db.$disconnect();
});

describe("Phase 1: Database RLS & PostgREST lockdown", () => {
  it("enables RLS on every public table and blocks anon REST reads/writes", async () => {
    const tables = await db.$queryRawUnsafe<{ relname: string; relrowsecurity: boolean }[]>(`
      SELECT c.relname, c.relrowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    `);
    assert.ok(tables.length >= 16);
    for (const row of tables) {
      assert.equal(row.relrowsecurity, true, `Expected RLS enabled on public.${row.relname}`);
    }

    const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    assert.ok(supaUrl && anonKey);

    for (const tbl of ["User", "Holder", "InventoryItem", "Reservation", "AuditLog"]) {
      const rGet = await fetch(`${supaUrl}/rest/v1/${tbl}?limit=1`, {
        headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` },
      });
      const rPost = await fetch(`${supaUrl}/rest/v1/${tbl}`, {
        method: "POST",
        headers: {
          apikey: anonKey,
          authorization: `Bearer ${anonKey}`,
          "content-type": "application/json",
        },
        body: "{}",
      });
      const rDel = await fetch(`${supaUrl}/rest/v1/${tbl}?id=eq.missing`, {
        method: "DELETE",
        headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` },
      });
      assert.ok([401, 403].includes(rGet.status), `${tbl} GET got ${rGet.status}`);
      assert.ok([401, 403].includes(rPost.status), `${tbl} POST got ${rPost.status}`);
      assert.ok([401, 403].includes(rDel.status), `${tbl} DELETE got ${rDel.status}`);
    }
  });
});

describe("Phase 3: Inventory PATCH invariants & Reservation integrity", () => {
  it("blocks arbitrary reservedQuantity, spec mutation under holds, low recordedQty, and clears stale physical checks", async () => {
    const itemRes = await hold.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        manufacturer: "SKF",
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
    assert.equal(itemRes.status, 201, itemRes.text);
    const itemId = itemRes.body.data.id;
    created.inventoryIds.push(itemId);
    created.auditEntityIds.push(itemId);

    // 1. Holder cannot fabricate reservedQuantity even when 0 holds exist
    const fakeReserve = await hold.api(`/api/inventory/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ reservedQuantity: 3 }),
    });
    assert.equal(fakeReserve.status, 409, fakeReserve.text);

    // 2. Editing confirmedQuantity without lastVerifiedAt clears physicallyVerifiedQuantity & lastVerifiedAt
    const editReported = await hold.api(`/api/inventory/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ confirmedQuantity: 5 }),
    });
    assert.equal(editReported.status, 200, editReported.text);
    assert.equal(editReported.body.data.physicallyVerifiedQuantity, null);
    assert.equal(editReported.body.data.lastVerifiedAt, null);
    assert.equal(editReported.body.data.freshness.confirmedAvailability, false);

    // 3. Create an active reservation (2 pcs) then guard specs & recordedQuantity
    const reqRes = await eng.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        manufacturer: "SKF",
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
        quantity: 2,
        urgency: "PLANNED_MAINTENANCE",
      }),
    });
    assert.equal(reqRes.status, 201, reqRes.text);
    created.requestIds.push(reqRes.body.data.id);

    const rsv = await eng.api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({
        requestId: reqRes.body.data.id,
        inventoryItemId: itemId,
        quantity: 2,
      }),
    });
    assert.equal(rsv.status, 201, rsv.text);

    const specMutate = await hold.api(`/api/inventory/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ designation: "6309-2RS" }),
    });
    assert.equal(specMutate.status, 409, specMutate.text);

    const dropRecorded = await hold.api(`/api/inventory/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify({ recordedQuantity: 1 }),
    });
    assert.equal(dropRecorded.status, 409, dropRecorded.text);

    // Cancel so teardown is clean
    const cancel = await eng.api(`/api/reservations/${rsv.body.data.id}/cancel`, { method: "POST" });
    assert.equal(cancel.status, 200, cancel.text);

    // GET /api/reservations/expire denies unauthenticated
    const anonExpire = await apiClient()("/api/reservations/expire", { method: "GET" });
    assert.ok([401, 503].includes(anonExpire.status));
  });
});

describe("Phase 4: XLSX ZIP limits, Groq bounded retry & resumable import recovery", () => {
  it("rejects decompression bombs, excessive entries, and macro payloads before ExcelJS load", () => {
    const hugeUncompressed = makeSyntheticZipCentralDir([
      { name: "xl/worksheets/sheet1.xml", compressedSize: 1024, uncompressedSize: 300 * 1024 * 1024 },
    ]);
    assert.throws(
      () => inspectXlsxZipContainer(hugeUncompressed, { maxUncompressedBytes: 25 * 1024 * 1024 }),
      (err: unknown) => err instanceof ImportFileError && err.status === 413,
    );

    const macroZip = makeSyntheticZipCentralDir([
      { name: "xl/vbaProject.bin", compressedSize: 200, uncompressedSize: 400 },
    ]);
    assert.throws(
      () => inspectXlsxZipContainer(macroZip),
      (err: unknown) => err instanceof ImportFileError && err.code === "CORRUPT_FILE",
    );

    const manyEntries = makeSyntheticZipCentralDir(
      Array.from({ length: 260 }, (_, idx) => ({
        name: `xl/entry-${idx}.xml`,
        compressedSize: 10,
        uncompressedSize: 20,
      })),
    );
    assert.throws(
      () => inspectXlsxZipContainer(manyEntries, { maxEntries: 250 }),
      (err: unknown) => err instanceof ImportFileError && err.status === 413,
    );
  });

  it("retries transient 429/503 Groq responses cleanly and recovers stale partial PROCESSING batches", async () => {
    let calls = 0;
    const validRowPayload = {
      rowId: "r1",
      partDescription: "SKF 6205-2RS",
      manufacturer: "SKF",
      designation: "6205-2RS",
      manufacturerPartNumber: null,
      category: null,
      quantity: 4,
      unit: "pcs",
      condition: "NEW" as const,
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
      binLocation: "Rack Z1",
      additionalSpecifications: null,
      fieldBasis: {
        partDescription: "stated",
        manufacturer: "stated",
        designation: "stated",
        manufacturerPartNumber: "unknown",
        category: "unknown",
        quantity: "stated",
        unit: "stated",
        condition: "stated",
        boreMm: "stated",
        outerDiameterMm: "stated",
        widthMm: "stated",
        binLocation: "stated",
        additionalSpecifications: "unknown",
      } as const,
      confidence: 0.95,
      warnings: [] as string[],
    };

    const res = await extractRowsWithGroqWithRetry(
      [{ rowId: "r1", rowNumber: 2, rawText: "SKF 6205-2RS 4 pcs", rawData: {} }],
      {
        config: { apiKey: "mock", model: "mock", baseUrl: "https://mock.invalid", timeoutMs: 1000 },
        maxAttempts: 3,
        fetchImpl: async () => {
          calls += 1;
          if (calls === 1) return new Response("rate limit", { status: 429, headers: { "retry-after": "0" } });
          if (calls === 2) return new Response("upstream error", { status: 503 });
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify({ rows: [validRowPayload] }) } }],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      },
    );
    assert.equal(calls, 3);
    assert.equal(res[0].designation, "6205-2RS");

    // Simulate a partial crash where row 1 is extracted and heartbeat expired > 3 min ago
    const oldTime = new Date(Date.now() - 180_000);
    const batch = await db.inventoryImportBatch.create({
      data: {
        holderId,
        uploadedById: hold.user.id,
        originalFilename: `stale-${RUN}.csv`,
        fileType: "csv",
        fileSize: 120,
        fileSha256: `stale${RUN}`.padEnd(64, "0").slice(0, 64),
        status: "PROCESSING",
        totalRows: 2,
        processedRows: 1,
        processingStartedAt: oldTime,
        heartbeatAt: oldTime,
        attempts: 1,
        rows: {
          create: [
            {
              rowNumber: 2,
              rawData: { columns: { designation: "6205-2RS" }, warnings: [] },
              rawText: "6205-2RS",
              extractedData: storedFromGroqRow(validRowPayload, "mock"),
              validationStatus: "VALID",
              validationErrors: [],
              validationWarnings: [],
              reviewStatus: "PENDING",
            },
            {
              rowNumber: 3,
              rawData: { columns: { designation: "6206-2RS" }, warnings: [] },
              rawText: "6206-2RS",
              validationStatus: "PENDING",
              validationErrors: [],
              validationWarnings: [],
              reviewStatus: "PENDING",
            },
          ],
        },
      },
      include: { rows: { orderBy: { rowNumber: "asc" } } },
    });
    created.batchIds.push(batch.id);

    const recovered = await recoverStaleImportBatch(db, batch.id);
    assert.equal(recovered, true);
    const afterRecover = await db.inventoryImportBatch.findUniqueOrThrow({ where: { id: batch.id } });
    assert.equal(afterRecover.status, "FAILED");

    // Resumable processing sends ONLY row 2 (pending) to Groq!
    const processedRowIds: string[] = [];
    await processImportBatch(batch.id, {
      db,
      config: { apiKey: "mock", model: "mock", baseUrl: "https://mock.invalid", timeoutMs: 1000 },
      extract: async (inputs) => {
        for (const inp of inputs) processedRowIds.push(inp.rowId);
        return inputs.map((inp) => ({
          ...validRowPayload,
          rowId: inp.rowId,
          designation: "6206-2RS",
          partDescription: "SKF 6206-2RS",
          condition: "NEW" as const,
          boreMm: 30,
          outerDiameterMm: 62,
          widthMm: 16,
        }));
      },
    });
    assert.deepEqual(processedRowIds, [batch.rows[1].id]);
    const finalBatch = await db.inventoryImportBatch.findUniqueOrThrow({ where: { id: batch.id } });
    assert.equal(finalBatch.status, "REVIEW");
    assert.equal(finalBatch.processedRows, 2);
  });
});

describe("Phase 5 & 6: Security headers, HttpOnly, CSRF, Rate limits & Matching past 200 items", () => {
  it("enforces HttpOnly cookie options, security headers, CSRF Origin/Content-Type, and rate limits", async () => {
    assert.equal(supabaseCookieOptions().httpOnly, true);

    const loginRes = await signIn(eng.user.email);
    assert.equal(loginRes.status, 200);
    assert.ok(
      loginRes.setCookies.some((c: string) => /httponly/i.test(c)),
      "Set-Cookie must include HttpOnly",
    );

    const healthResp = await fetch(`${BASE_URL}/api/health`);
    assert.equal(healthResp.headers.get("x-frame-options"), "DENY");
    assert.equal(healthResp.headers.get("x-content-type-options"), "nosniff");
    assert.ok(healthResp.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"));

    // Cross-origin CSRF rejected
    const csrfPost = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: "POST",
      headers: {
        origin: "https://evil-attacker.example",
        cookie: eng.session.cookie,
      },
    });
    assert.equal(csrfPost.status, 403);

    // Non-JSON Content-Type rejected 415
    const formPost = await fetch(`${BASE_URL}/api/requests`, {
      method: "POST",
      headers: {
        cookie: eng.session.cookie,
        "content-type": "text/plain",
      },
      body: JSON.stringify({ designation: "6205-2RS" }),
    });
    assert.equal(formPost.status, 415);

    // Oversized JSON body > 64KB rejected 413 cleanly
    const hugeRes = await eng.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({ designation: "6205-2RS", padding: "x".repeat(70 * 1024) }),
    });
    assert.equal(hugeRes.status, 413);

    // DB-backed atomic sliding rate limiter blocks excess calls with 429 + Retry-After
    const rlIdent = `ratelimit.probe.${RUN}`;
    const r1 = await enforceRateLimit(db, { scope: "auth:login:probe", identifier: rlIdent, limit: 2, windowMs: 60_000 });
    const r2 = await enforceRateLimit(db, { scope: "auth:login:probe", identifier: rlIdent, limit: 2, windowMs: 60_000 });
    const r3 = await enforceRateLimit(db, { scope: "auth:login:probe", identifier: rlIdent, limit: 2, windowMs: 60_000 });
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, false);
    if (!r3.ok) {
      assert.equal(r3.response.status, 429);
      assert.ok(r3.response.headers.get("retry-after"));
    }
  });

  it("finds valid T1 matches even when >200 newer unrelated inventory items exist", async () => {
    // Seed target item OLDER than 205 filler items
    const oldDate = new Date(Date.now() - 86_400_000 * 30);
    const targetItem = await db.inventoryItem.create({
      data: {
        holderId,
        designation: "6208-2RS",
        normalizedDesignation: "6208-2RS",
        manufacturer: "SKF",
        condition: "NEW",
        boreMm: 40,
        outerDiameterMm: 80,
        widthMm: 18,
        recordedQuantity: 5,
        confirmedQuantity: 5,
        reservedQuantity: 0,
        lastVerifiedAt: oldDate,
      },
    });
    created.inventoryIds.push(targetItem.id);

    // Insert 205 newer unrelated SKUs so naive global take: 200 would miss 6208-2RS!
    const fillerRows = Array.from({ length: 205 }, (_, i) => ({
      holderId,
      designation: `99${String(i).padStart(3, "0")}-ZZ`,
      normalizedDesignation: `99${String(i).padStart(3, "0")}-ZZ`,
      manufacturer: "FAG",
      condition: "NEW" as const,
      recordedQuantity: 3,
      confirmedQuantity: 3,
      reservedQuantity: 0,
      lastVerifiedAt: new Date(),
    }));
    await db.inventoryItem.createMany({ data: fillerRows });
    const createdFillers = await db.inventoryItem.findMany({
      where: { holderId, designation: { startsWith: "99" } },
      select: { id: true },
    });
    for (const f of createdFillers) created.inventoryIds.push(f.id);

    const reqRow = await db.spareRequest.create({
      data: {
        reference: `SR-205-${RUN_NUM}`.slice(0, 32),
        requesterId: eng.user.id,
        designation: "6208-2RS",
        normalizedDesignation: "6208-2RS",
        manufacturer: "SKF",
        boreMm: 40,
        outerDiameterMm: 80,
        widthMm: 18,
        quantity: 2,
        urgency: "PLANNED_MAINTENANCE",
      },
    });
    created.requestIds.push(reqRow.id);

    const service = createMatchService(createPrismaMatchRepository(db));
    const result = await service.getMatches(reqRow.id);
    const hit = result.tiers.matches.find((m) => m.inventoryItemId === targetItem.id);
    assert.ok(hit, "Target T1 item 6208-2RS must still match even past 205 newer items");
    assert.equal(hit.tier, "T1");
  });
});
