/**
 * Telegram webhook crash-safety, atomic transaction, lease recovery,
 * fencing, and concurrency tests against real PostgreSQL + mock Telegram API.
 *
 * Covers:
 *  1. Crash immediately after update receipt (`RECEIVED`).
 *  2. Crash during business processing (full transaction rollback + `FAILED`).
 *  3. Duplicate concurrent delivery (`FOR UPDATE` + `in_progress` lease guard).
 *  4. Retry after failed processing attempt AND stale `PROCESSING` recovery + fencing.
 *  5. Successful update replay (`PROCESSED` -> `duplicate: true`, zero extra work).
 *  6. Verification response side effects occurring exactly once (`reservedQuantity` preserved).
 *
 * Run:
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test tests/telegram-crash-safety.test.ts
 */

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import type { TelegramConfig } from "../src/lib/telegram/config.ts";
import { hashTelegramLinkToken } from "../src/lib/telegram/linking.ts";
import {
  deliverTelegramWebhookUpdate,
  parseTelegramUpdate,
  type ParsedTelegramUpdate,
} from "../src/lib/telegram/webhook.ts";

try {
  process.loadEnvFile(".env");
} catch {
  // Optional in environments where vars come from shell.
}

const db = new PrismaClient({
  datasourceUrl: process.env.DATABASE_URL,
  log: [],
});

const RUN = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const UPDATE_BASE = 9_000_000_000 + Math.floor(Math.random() * 100_000_000);
const TG_CHAT_NUM = 800_000_000 + Math.floor(Math.random() * 100_000_000);
const TG_CHAT_ID = String(TG_CHAT_NUM);

const mockCalls: Array<{ url: string; body: Record<string, unknown> | null }> = [];
const mockServer = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: Record<string, unknown> | null = null;
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    } catch {
      body = null;
    }
    mockCalls.push({ url: req.url ?? "", body });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: { message_id: 101 } }));
  });
});

let telegramConfig: TelegramConfig;

const created = {
  userIds: [] as string[],
  holderIds: [] as string[],
  inventoryIds: [] as string[],
  requestIds: [] as string[],
  verificationIds: [] as string[],
  updateIds: [] as bigint[],
  linkTokenIds: [] as string[],
};

let engineerUserId = "";
let holderId = "";
let holderUserId = "";
let linkId = "";

function parseOrThrow(payload: unknown): ParsedTelegramUpdate {
  const parsed = parseTelegramUpdate(payload);
  assert.ok(parsed, "test payload must be a valid Telegram update");
  created.updateIds.push(BigInt(parsed.updateId));
  return parsed;
}

function makeSkipNoteCallbackUpdate(updateId: number, verificationId: string) {
  return parseOrThrow({
    update_id: updateId,
    callback_query: {
      id: `cb_${RUN}_${updateId}`,
      from: {
        id: TG_CHAT_NUM,
        is_bot: false,
        first_name: "Crash",
        last_name: "Tester",
        username: "crash_tester",
      },
      message: {
        message_id: 500,
        chat: { id: TG_CHAT_NUM, type: "private" },
      },
      data: `vn:${verificationId}`,
    },
  });
}

function makeActionCallbackUpdate(
  updateId: number,
  action: "c" | "p" | "u" | "h",
  verificationId: string,
) {
  return parseOrThrow({
    update_id: updateId,
    callback_query: {
      id: `cb_${RUN}_${updateId}`,
      from: {
        id: TG_CHAT_NUM,
        is_bot: false,
        first_name: "Crash",
        last_name: "Tester",
        username: "crash_tester",
      },
      message: {
        message_id: 501,
        chat: { id: TG_CHAT_NUM, type: "private" },
      },
      data: `vr:${action}:${verificationId}`,
    },
  });
}

function makeStartUpdate(updateId: number, rawToken: string) {
  return parseOrThrow({
    update_id: updateId,
    message: {
      message_id: 600,
      from: {
        id: TG_CHAT_NUM + 1,
        is_bot: false,
        first_name: "Start",
        username: "start_tester",
      },
      chat: { id: TG_CHAT_NUM + 1, type: "private" },
      text: `/start ${rawToken}`,
    },
  });
}

async function seedPendingDraftScenario(tag: string) {
  const suffix = `${RUN}_${tag}`;
  const item = await db.inventoryItem.create({
    data: {
      holderId,
      designation: `6205-2RS-${tag}`,
      normalizedDesignation: `6205-2RS-${tag}`,
      manufacturer: "SKF",
      recordedQuantity: 10,
      confirmedQuantity: 4,
      reservedQuantity: 2,
      physicallyVerifiedQuantity: null,
    },
  });
  created.inventoryIds.push(item.id);

  const reqRow = await db.spareRequest.create({
    data: {
      reference: `SR-CS-${tag}-${RUN}`.slice(0, 32),
      requesterId: engineerUserId,
      designation: `6205-2RS-${tag}`,
      normalizedDesignation: `6205-2RS-${tag}`,
      quantity: 5,
      urgency: "PLANNED_MAINTENANCE",
    },
  });
  created.requestIds.push(reqRow.id);

  const ver = await db.verificationRequest.create({
    data: {
      reference: `VR-CS-${tag}-${RUN}`.slice(0, 32),
      requestId: reqRow.id,
      holderId,
      inventoryItemId: item.id,
      status: "PENDING",
      requestedQuantity: 5,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      conversationStep: "AWAITING_NOTE",
      conversationAction: "CONFIRM",
      draftDesignation: `6205-2RS-${tag}`,
      draftQuantity: 6,
      draftCondition: "NEW",
      conversationUpdatedAt: new Date(),
    },
  });
  created.verificationIds.push(ver.id);

  void suffix;
  return { item, reqRow, ver };
}

before(async () => {
  await new Promise<void>((resolve) => {
    mockServer.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = mockServer.address();
  assert.ok(addr && typeof addr === "object");

  telegramConfig = {
    botToken: "123456:crash-safety-mock-token",
    botUsername: "spareaid_crash_test_bot",
    apiBaseUrl: `http://127.0.0.1:${addr.port}`,
    timeoutMs: 5_000,
    maxSendAttempts: 2,
    retryDelayMs: 10,
    linkTtlMinutes: 10,
    verificationTtlMinutes: 120,
    maxUpdatesPerMinute: 100,
    linkTokensPerTenMinutes: 50,
  };

  const engineer = await db.user.create({
    data: {
      email: `crash.eng.${RUN.toLowerCase()}@spareaid.invalid`,
      name: "Crash Test Engineer",
      role: "ENGINEER",
    },
  });
  engineerUserId = engineer.id;
  created.userIds.push(engineer.id);

  const holder = await db.holder.create({
    data: {
      code: `CS-${RUN}`.slice(0, 32),
      name: "Crash Safety Holder",
      active: true,
    },
  });
  holderId = holder.id;
  created.holderIds.push(holder.id);

  const holderUser = await db.user.create({
    data: {
      email: `crash.holder.${RUN.toLowerCase()}@spareaid.invalid`,
      name: "Crash Test Holder",
      role: "HOLDER",
      holderId: holder.id,
    },
  });
  holderUserId = holderUser.id;
  created.userIds.push(holderUser.id);

  const link = await db.telegramAccountLink.create({
    data: {
      holderId: holder.id,
      telegramChatId: TG_CHAT_ID,
      telegramUserId: TG_CHAT_ID,
      telegramUsername: "crash_tester",
      telegramDisplayName: "Crash Tester",
      linkedById: holderUser.id,
    },
  });
  linkId = link.id;
  assert.ok(linkId);
});

after(async () => {
  if (created.verificationIds.length > 0) {
    await db.auditLog.deleteMany({
      where: { entityType: "VerificationRequest", entityId: { in: created.verificationIds } },
    });
    await db.verificationResponse.deleteMany({
      where: { verificationRequestId: { in: created.verificationIds } },
    });
    await db.verificationRequest.deleteMany({
      where: { id: { in: created.verificationIds } },
    });
  }
  if (created.inventoryIds.length > 0) {
    await db.auditLog.deleteMany({
      where: { entityType: "InventoryItem", entityId: { in: created.inventoryIds } },
    });
    await db.inventoryItem.deleteMany({ where: { id: { in: created.inventoryIds } } });
  }
  if (created.requestIds.length > 0) {
    await db.spareRequest.deleteMany({ where: { id: { in: created.requestIds } } });
  }
  if (created.updateIds.length > 0) {
    await db.telegramUpdate.deleteMany({ where: { updateId: { in: created.updateIds } } });
  }
  if (created.holderIds.length > 0) {
    await db.auditLog.deleteMany({
      where: { entityType: "Holder", entityId: { in: created.holderIds } },
    });
    await db.telegramLinkToken.deleteMany({ where: { holderId: { in: created.holderIds } } });
    await db.telegramAccountLink.deleteMany({ where: { holderId: { in: created.holderIds } } });
  }
  if (created.userIds.length > 0) {
    await db.user.deleteMany({ where: { id: { in: created.userIds } } });
  }
  if (created.holderIds.length > 0) {
    await db.holder.deleteMany({ where: { id: { in: created.holderIds } } });
  }
  await db.$disconnect();
  await new Promise<void>((resolve) => mockServer.close(() => resolve()));
});

describe("Telegram webhook crash safety and exact-once processing", () => {
  it("1. recovers safely after a crash immediately following RECEIVED receipt", async () => {
    const { item, ver } = await seedPendingDraftScenario("S1");
    const updateId = UPDATE_BASE + 1;
    const parsed = makeSkipNoteCallbackUpdate(updateId, ver.id);
    const beforeCalls = mockCalls.length;

    await assert.rejects(
      () =>
        deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
          onAfterReceipt: () => {
            throw new Error("SIMULATED_CRASH_AFTER_RECEIPT");
          },
        }),
      /SIMULATED_CRASH_AFTER_RECEIPT/,
    );

    // Persisted in RECEIVED state with 0 attempts and zero business mutations.
    const stuck = await db.telegramUpdate.findUnique({
      where: { updateId: BigInt(updateId) },
    });
    assert.ok(stuck);
    assert.equal(stuck.status, "RECEIVED");
    assert.equal(stuck.attempts, 0);
    assert.equal(stuck.processedAt, null);
    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: ver.id } }),
      0,
    );
    assert.equal(mockCalls.length, beforeCalls, "no Telegram messages sent on crash");

    // Telegram retries the same update_id -> processed completely once.
    const retry = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig);
    assert.deepEqual(retry, { kind: "processed", duplicate: false, attempts: 1 });

    const completedUpdate = await db.telegramUpdate.findUnique({
      where: { updateId: BigInt(updateId) },
    });
    assert.equal(completedUpdate?.status, "PROCESSED");
    assert.equal(completedUpdate?.attempts, 1);

    const updatedItem = await db.inventoryItem.findUnique({ where: { id: item.id } });
    assert.equal(updatedItem?.confirmedQuantity, 6);
    assert.equal(updatedItem?.physicallyVerifiedQuantity, 6);
    assert.equal(updatedItem?.reservedQuantity, 2, "reservedQuantity stays untouched");
    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: ver.id } }),
      1,
    );
  });

  it("2 & 4a. rolls back partial business mutations on crash mid-transaction, marks FAILED, and succeeds on retry", async () => {
    const { item, ver } = await seedPendingDraftScenario("S2");
    const updateId = UPDATE_BASE + 2;
    const parsed = makeSkipNoteCallbackUpdate(updateId, ver.id);
    const beforeCalls = mockCalls.length;

    const first = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
      onBeforeTxCommit: async (tx) => {
        // Confirm business writes occurred inside the open transaction before crashing.
        const inTxCount = await tx.verificationResponse.count({
          where: { verificationRequestId: ver.id },
        });
        assert.equal(inTxCount, 1);
        throw new Error("SIMULATED_MID_TX_CRASH");
      },
    });

    assert.equal(first.kind, "failed");
    assert.equal(first.attempts, 1);

    // TelegramUpdate marked FAILED (never PROCESSED).
    const failedUpdate = await db.telegramUpdate.findUnique({
      where: { updateId: BigInt(updateId) },
    });
    assert.equal(failedUpdate?.status, "FAILED");
    assert.equal(failedUpdate?.processedAt, null);
    assert.equal(failedUpdate?.attempts, 1);

    // Every DB mutation from the failed tx was rolled back completely.
    const verAfterCrash = await db.verificationRequest.findUnique({
      where: { id: ver.id },
    });
    assert.equal(verAfterCrash?.status, "PENDING");
    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: ver.id } }),
      0,
    );
    assert.equal(
      await db.auditLog.count({
        where: { entityType: "VerificationRequest", entityId: ver.id },
      }),
      0,
    );
    const itemAfterCrash = await db.inventoryItem.findUnique({ where: { id: item.id } });
    assert.equal(itemAfterCrash?.confirmedQuantity, 4);
    assert.equal(itemAfterCrash?.physicallyVerifiedQuantity, null);
    assert.equal(itemAfterCrash?.reservedQuantity, 2);
    assert.equal(mockCalls.length, beforeCalls, "zero outbound replies during failed tx");

    // Retry succeeds on attempt 2.
    const retry = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig);
    assert.deepEqual(retry, { kind: "processed", duplicate: false, attempts: 2 });

    const verAfterRetry = await db.verificationRequest.findUnique({
      where: { id: ver.id },
    });
    assert.equal(verAfterRetry?.status, "CONFIRMED");
    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: ver.id } }),
      1,
    );
  });

  it("3. prevents two concurrent deliveries of the same update from double-executing business logic", async () => {
    const { item, ver } = await seedPendingDraftScenario("S3");
    const updateId = UPDATE_BASE + 3;
    const parsed = makeSkipNoteCallbackUpdate(updateId, ver.id);
    const beforeCalls = mockCalls.length;

    let markWorker1InFlight!: () => void;
    const worker1InFlight = new Promise<void>((resolve) => {
      markWorker1InFlight = resolve;
    });
    let releaseWorker1!: () => void;
    const worker1Gate = new Promise<void>((resolve) => {
      releaseWorker1 = resolve;
    });

    const p1 = deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
      onAfterClaim: async () => {
        markWorker1InFlight();
        await worker1Gate;
      },
    });

    await worker1InFlight;

    // Concurrent duplicate arrives while Worker 1 holds the PROCESSING lease.
    const concurrentResult = await deliverTelegramWebhookUpdate(
      db,
      parsed,
      telegramConfig,
    );
    assert.deepEqual(concurrentResult, {
      kind: "in_progress",
      duplicate: true,
      attempts: 1,
    });

    releaseWorker1();
    const p1Result = await p1;
    assert.deepEqual(p1Result, { kind: "processed", duplicate: false, attempts: 1 });

    // Exactly one VerificationResponse, one set of audit logs, untouched reservedQuantity.
    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: ver.id } }),
      1,
    );
    assert.equal(
      await db.auditLog.count({
        where: {
          entityType: "VerificationRequest",
          entityId: ver.id,
          action: "verification.responded",
        },
      }),
      1,
    );
    const itemAfter = await db.inventoryItem.findUnique({ where: { id: item.id } });
    assert.equal(itemAfter?.confirmedQuantity, 6);
    assert.equal(itemAfter?.reservedQuantity, 2);

    const repliesSent = mockCalls.slice(beforeCalls);
    assert.equal(repliesSent.length, 2, "one callback answer + one confirmation message");
  });

  it("4b. reclaims stale PROCESSING updates via lease expiry and fences superseded slow workers", async () => {
    const { item, ver } = await seedPendingDraftScenario("S4");
    const updateId = UPDATE_BASE + 4;
    const parsed = makeSkipNoteCallbackUpdate(updateId, ver.id);
    const t0 = new Date("2026-12-16T10:00:00.000Z");

    // First, simulate a process crash right after acquiring PROCESSING lease (attempt 1).
    await assert.rejects(
      () =>
        deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
          now: t0,
          staleProcessingMs: 10_000,
          onAfterClaim: () => {
            throw new Error("SIMULATED_CRASH_WHILE_PROCESSING");
          },
        }),
      /SIMULATED_CRASH_WHILE_PROCESSING/,
    );

    // Retry inside active lease window (t0 + 5s) must return in_progress without preempting.
    const tooEarly = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
      now: new Date(t0.getTime() + 5_000),
      staleProcessingMs: 10_000,
    });
    assert.deepEqual(tooEarly, { kind: "in_progress", duplicate: true, attempts: 1 });

    // Second, test fencing: Worker A claims stale PROCESSING at t0 + 15s (attempt 2),
    // pauses before entering Tx C; meanwhile Worker B reclaims at t0 + 30s (attempt 3)
    // and finishes PROCESSED. When Worker A resumes Tx C, its fenced commit fails and rolls back.
    let workerAClaimed!: () => void;
    const workerAReady = new Promise<void>((resolve) => {
      workerAClaimed = resolve;
    });
    let allowWorkerAResume!: () => void;
    const workerAGate = new Promise<void>((resolve) => {
      allowWorkerAResume = resolve;
    });

    const slowWorker = deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
      now: new Date(t0.getTime() + 15_000),
      staleProcessingMs: 10_000,
      onAfterClaim: async () => {
        workerAClaimed();
        await workerAGate;
      },
    });

    await workerAReady;

    const recovery = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
      now: new Date(t0.getTime() + 30_000),
      staleProcessingMs: 10_000,
    });
    assert.deepEqual(recovery, { kind: "processed", duplicate: false, attempts: 3 });

    allowWorkerAResume();
    const slowOutcome = await slowWorker;
    assert.deepEqual(slowOutcome, {
      kind: "in_progress",
      duplicate: true,
      attempts: 2,
    });

    const finalUpdate = await db.telegramUpdate.findUnique({
      where: { updateId: BigInt(updateId) },
    });
    assert.equal(finalUpdate?.status, "PROCESSED");
    assert.equal(finalUpdate?.attempts, 3);

    // VerificationResponse count must strictly be 1 (slow worker rolled back).
    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: ver.id } }),
      1,
    );
    const updatedItem = await db.inventoryItem.findUnique({ where: { id: item.id } });
    assert.equal(updatedItem?.confirmedQuantity, 6);
    assert.equal(updatedItem?.reservedQuantity, 2);
  });

  it("5 & 6. acknowledges successful replays without repeating verification or audit side effects", async () => {
    const { item, ver } = await seedPendingDraftScenario("S5");
    const updateId = UPDATE_BASE + 5;
    const parsed = makeActionCallbackUpdate(updateId, "u", ver.id);
    // Note: item.reservedQuantity === 2, so UNAVAILABLE is rejected with NOT_PENDING
    // (0 responses, 0 stock change). First release reservedQuantity to test full UNAVAILABLE side effects cleanly.
    await db.inventoryItem.update({
      where: { id: item.id },
      data: { reservedQuantity: 0 },
    });

    const beforeCalls = mockCalls.length;
    const first = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig);
    assert.deepEqual(first, { kind: "processed", duplicate: false, attempts: 1 });
    const afterFirstCalls = mockCalls.length;
    assert.equal(afterFirstCalls - beforeCalls, 2);

    // Replay sequentially AND concurrently.
    const replay1 = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig);
    const [replay2, replay3] = await Promise.all([
      deliverTelegramWebhookUpdate(db, parsed, telegramConfig),
      deliverTelegramWebhookUpdate(db, parsed, telegramConfig),
    ]);

    for (const replay of [replay1, replay2, replay3]) {
      assert.deepEqual(replay, {
        kind: "duplicate",
        duplicate: true,
        status: "PROCESSED",
      });
    }

    assert.equal(mockCalls.length, afterFirstCalls, "replays send zero extra messages");
    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: ver.id } }),
      1,
    );
    assert.equal(
      await db.auditLog.count({
        where: {
          entityType: "VerificationRequest",
          entityId: ver.id,
          action: "verification.responded",
        },
      }),
      1,
    );
    assert.equal(
      await db.auditLog.count({
        where: {
          entityType: "InventoryItem",
          entityId: item.id,
          action: "inventory.telegram.verified",
        },
      }),
      1,
    );

    const row = await db.telegramUpdate.findUnique({
      where: { updateId: BigInt(updateId) },
    });
    assert.equal(row?.attempts, 1);
    assert.equal(row?.status, "PROCESSED");
  });

  it("also keeps /start linking atomic when crashing mid-transaction", async () => {
    const secondHolder = await db.holder.create({
      data: {
        code: `CS2-${RUN}`.slice(0, 32),
        name: "Crash Safety Link Holder",
        active: true,
      },
    });
    created.holderIds.push(secondHolder.id);

    const rawToken = `Tok${RUN}1234567890abcd`;
    const linkToken = await db.telegramLinkToken.create({
      data: {
        holderId: secondHolder.id,
        createdById: holderUserId,
        tokenHash: hashTelegramLinkToken(rawToken),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    created.linkTokenIds.push(linkToken.id);

    const updateId = UPDATE_BASE + 6;
    const parsed = makeStartUpdate(updateId, rawToken);

    const failed = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig, {
      onBeforeTxCommit: () => {
        throw new Error("CRASH_DURING_START_LINK");
      },
    });
    assert.equal(failed.kind, "failed");

    // Token must still be unused and account link must NOT exist after rollback.
    const tokenAfterCrash = await db.telegramLinkToken.findUnique({
      where: { id: linkToken.id },
    });
    assert.equal(tokenAfterCrash?.usedAt, null);
    assert.equal(
      await db.telegramAccountLink.count({ where: { holderId: secondHolder.id } }),
      0,
    );

    // Retry consumes token and creates link atomically.
    const retried = await deliverTelegramWebhookUpdate(db, parsed, telegramConfig);
    assert.deepEqual(retried, { kind: "processed", duplicate: false, attempts: 2 });

    const tokenAfterRetry = await db.telegramLinkToken.findUnique({
      where: { id: linkToken.id },
    });
    assert.ok(tokenAfterRetry?.usedAt);
    assert.equal(
      await db.telegramAccountLink.count({ where: { holderId: secondHolder.id } }),
      1,
    );
  });
});
