/**
 * Complete bidirectional communication & transactional outbox test suite
 * covering Scenarios A through I, cross-account security, unread tracking,
 * and message rate limiting against real PostgreSQL and HTTP API routes.
 */

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  countUnreadVerifications,
  createVerificationRequest,
  markVerificationRead,
  postVerificationMessage,
  submitInAppVerificationResponse,
  VerificationServiceError,
} from "../src/lib/verification/service.ts";
import { flushTelegramOutbox } from "../src/lib/telegram/outbox.ts";
import {
  deliverTelegramWebhookUpdate,
  parseTelegramUpdate,
} from "../src/lib/telegram/webhook.ts";
import type { TelegramConfig } from "../src/lib/telegram/config.ts";
import {
  apiClient,
  BASE_URL,
  cleanupIdentities,
  createIdentity,
  // @ts-expect-error untyped mjs test helper
} from "./helpers/auth.mjs";

try {
  process.loadEnvFile(".env");
} catch {}

const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });
const RUN = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const RUN_NUM = String(Date.now()).slice(-4);
const WEBHOOK_SECRET =
  process.env.TELEGRAM_WEBHOOK_SECRET && process.env.TELEGRAM_WEBHOOK_SECRET.length >= 16
    ? process.env.TELEGRAM_WEBHOOK_SECRET
    : "spareaid-test-webhook-secret-1234";

const created = {
  userIds: [] as string[],
  authUserIds: [] as string[],
  holderIds: [] as string[],
  holderCodes: [] as string[],
  inventoryIds: [] as string[],
  requestIds: [] as string[],
  verificationIds: [] as string[],
  auditEntityIds: [] as string[],
  telegramUpdateIds: [] as bigint[],
  linkIds: [] as string[],
};

type RecordedMockCall = {
  method: string;
  body: Record<string, unknown>;
  status: number;
  messageId: number | null;
};

const mockCalls: RecordedMockCall[] = [];
let mockFailMode = false;
let nextTgMessageId = 7000;
let mockServer: http.Server;
let mockBaseUrl = "";

const anon = apiClient();
let engA: Awaited<ReturnType<typeof createIdentity>>;
let engB: Awaited<ReturnType<typeof createIdentity>>;
let holdA: Awaited<ReturnType<typeof createIdentity>>;
let holdB: Awaited<ReturnType<typeof createIdentity>>;
let holderAId = "";
let holderBId = "";

const chatA = `5100${RUN_NUM}`;
const tgUserA = `6100${RUN_NUM}`;
const chatB = `5200${RUN_NUM}`;
const tgUserB = `6200${RUN_NUM}`;

let nextUpdateSeq = Number(`9${RUN_NUM}00`);
function nextUpdateId() {
  nextUpdateSeq += 1;
  created.telegramUpdateIds.push(BigInt(nextUpdateSeq));
  return nextUpdateSeq;
}

function makeConfig(): TelegramConfig {
  return {
    botToken: "123456:mock-bidir-token",
    botUsername: "spareaid_bidir_bot",
    apiBaseUrl: mockBaseUrl,
    timeoutMs: 3_000,
    maxSendAttempts: 1,
    retryDelayMs: 1,
    linkTtlMinutes: 10,
    verificationTtlMinutes: 120,
    maxUpdatesPerMinute: 40,
    linkTokensPerTenMinutes: 10,
  };
}

const REAL_SPECS: Record<string, { designation: string; bore: number; od: number; width: number }> = {
  ABC: { designation: "6205-2RS", bore: 25, od: 52, width: 15 },
  OUTBOX: { designation: "6206-2RS", bore: 30, od: 62, width: 16 },
  SEC: { designation: "6207-2RS", bore: 35, od: 72, width: 17 },
  NOTG: { designation: "6208-2RS", bore: 40, od: 80, width: 18 },
};

async function seedPair(tag: string, reservedQty = 0) {
  const spec = REAL_SPECS[tag] ?? REAL_SPECS.ABC;
  const item = await db.inventoryItem.create({
    data: {
      holderId: holderAId,
      designation: spec.designation,
      normalizedDesignation: spec.designation,
      manufacturer: "SKF",
      condition: "NEW",
      boreMm: spec.bore,
      outerDiameterMm: spec.od,
      widthMm: spec.width,
      recordedQuantity: 8,
      confirmedQuantity: 8,
      reservedQuantity: reservedQty,
      binLocation: `BIN-${tag}`,
    },
  });
  created.inventoryIds.push(item.id);
  created.auditEntityIds.push(item.id);

  const reqRow = await db.spareRequest.create({
    data: {
      reference: `SR-BD-${tag}-${RUN_NUM}`.slice(0, 32),
      requesterId: engA.user.id,
      designation: spec.designation,
      normalizedDesignation: spec.designation,
      manufacturer: "SKF",
      boreMm: spec.bore,
      outerDiameterMm: spec.od,
      widthMm: spec.width,
      quantity: 3,
      urgency: "PLANNED_MAINTENANCE",
      machineLine: `Bidir Line ${tag}`,
    },
  });
  created.requestIds.push(reqRow.id);
  created.auditEntityIds.push(reqRow.id);

  return { item, reqRow };
}

before(async () => {
  mockServer = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = req.url ?? "";
      const method = url.split("/").pop() ?? "";
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: Record<string, unknown> = {};
      try {
        body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {}

      if (mockFailMode) {
        mockCalls.push({ method, body, status: 500, messageId: null });
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, description: "Mock Telegram outage" }));
        return;
      }

      const mid = method === "sendMessage" ? ++nextTgMessageId : null;
      mockCalls.push({ method, body, status: 200, messageId: mid });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          mid !== null ? { ok: true, result: { message_id: mid } } : { ok: true, result: true },
        ),
      );
    });
  });

  await new Promise<void>((resolve) => {
    mockServer.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = mockServer.address();
  assert.ok(addr && typeof addr === "object");
  mockBaseUrl = `http://127.0.0.1:${addr.port}`;

  const hA = await db.holder.create({
    data: { code: `BA-${RUN_NUM}`.slice(0, 32), name: "Bidir Holder A", active: true },
  });
  const hB = await db.holder.create({
    data: { code: `BB-${RUN_NUM}`.slice(0, 32), name: "Bidir Holder B", active: true },
  });
  holderAId = hA.id;
  holderBId = hB.id;
  created.holderIds.push(hA.id, hB.id);

  engA = await createIdentity(db, {
    email: `bidir.enga.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Bidir Engineer A",
    role: "ENGINEER",
  });
  engB = await createIdentity(db, {
    email: `bidir.engb.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Bidir Engineer B",
    role: "ENGINEER",
  });
  holdA = await createIdentity(db, {
    email: `bidir.holda.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Bidir Holder User A",
    role: "HOLDER",
    holderId: hA.id,
  });
  holdB = await createIdentity(db, {
    email: `bidir.holdb.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Bidir Holder User B",
    role: "HOLDER",
    holderId: hB.id,
  });
  for (const acc of [engA, engB, holdA, holdB]) {
    created.userIds.push(acc.user.id);
    created.authUserIds.push(acc.authUser.id);
  }

  const linkA = await db.telegramAccountLink.create({
    data: {
      holderId: hA.id,
      telegramChatId: chatA,
      telegramUserId: tgUserA,
      telegramUsername: "bidir_holder_a",
      linkedById: holdA.user.id,
    },
  });
  const linkB = await db.telegramAccountLink.create({
    data: {
      holderId: hB.id,
      telegramChatId: chatB,
      telegramUserId: tgUserB,
      telegramUsername: "bidir_holder_b",
      linkedById: holdB.user.id,
    },
  });
  created.linkIds.push(linkA.id, linkB.id);
});

after(async () => {
  if (created.telegramUpdateIds.length > 0) {
    await db.telegramUpdate
      .deleteMany({ where: { updateId: { in: created.telegramUpdateIds } } })
      .catch(() => {});
  }
  if (created.verificationIds.length > 0) {
    await db.auditLog
      .deleteMany({
        where: { entityType: "VerificationRequest", entityId: { in: created.verificationIds } },
      })
      .catch(() => {});
    await db.telegramOutbox
      .deleteMany({ where: { verificationRequestId: { in: created.verificationIds } } })
      .catch(() => {});
    await db.verificationMessage
      .deleteMany({ where: { verificationRequestId: { in: created.verificationIds } } })
      .catch(() => {});
    await db.verificationResponse
      .deleteMany({ where: { verificationRequestId: { in: created.verificationIds } } })
      .catch(() => {});
    await db.verificationRequest
      .deleteMany({ where: { id: { in: created.verificationIds } } })
      .catch(() => {});
  }
  if (created.linkIds.length > 0) {
    await db.telegramAccountLink.deleteMany({ where: { id: { in: created.linkIds } } }).catch(() => {});
  }
  await cleanupIdentities(db, created);
  await db.$disconnect();
  await new Promise<void>((resolve) => mockServer.close(() => resolve()));
});

function withEnv(vars: Record<string, string | undefined>) {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(vars)) {
    prev.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return () => {
    for (const [k, v] of prev.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
}

describe("Complete Bidirectional SpareAid <-> Telegram Communication", () => {
  it("Scenarios A, B, C, D, F, I: full end-to-end synchronized conversation & callback lifecycle", async () => {
    const restore = withEnv({
      TELEGRAM_BOT_TOKEN: "123456:mock-bidir-token",
      TELEGRAM_BOT_USERNAME: "spareaid_bidir_bot",
      TELEGRAM_API_BASE_URL: mockBaseUrl,
      TELEGRAM_MAX_SEND_ATTEMPTS: "1",
      TELEGRAM_RETRY_DELAY_MS: "1",
    });

    try {
      const { item, reqRow } = await seedPair("ABC", 2);
      const callsBefore = mockCalls.length;

      // Scenario A: Engineer sends verification request from app -> Holder gets in-app AND Telegram
      const createdVr = await createVerificationRequest(db, {
        requestId: reqRow.id,
        inventoryItemId: item.id,
        actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
      });
      const vrId = createdVr.verification.id;
      const vrRef = createdVr.verification.reference;
      created.verificationIds.push(vrId);

      assert.equal(createdVr.sent, true);
      assert.equal(createdVr.channel, "telegram");
      assert.equal(createdVr.verification.deliveryStatus, "SENT");

      const newCallsA = mockCalls.slice(callsBefore);
      assert.equal(newCallsA.length, 1);
      assert.equal(newCallsA[0].method, "sendMessage");
      assert.equal(String(newCallsA[0].body.chat_id), chatA);
      const tgInitialMessageId = newCallsA[0].messageId!;
      assert.ok(tgInitialMessageId > 0);

      // Verify outbox record persisted SENT & Holder sees it in-app via HTTP /api/verifications
      const outboxRow = await db.telegramOutbox.findFirst({
        where: { verificationRequestId: vrId, kind: "VERIFICATION_REQUEST" },
      });
      assert.ok(outboxRow);
      assert.equal(outboxRow.status, "SENT");

      const holdQueue = await holdA.api("/api/verifications");
      assert.equal(holdQueue.status, 200);
      const holdItem = holdQueue.body.data.find((x: { id: string }) => x.id === vrId);
      assert.ok(holdItem);
      assert.equal(holdItem.unreadCount, 1);

      // Scenario C: Engineer replies from app -> Holder gets it in-app AND Telegram
      const callsBeforeC = mockCalls.length;
      const engReplyDto = await postVerificationMessage(db, {
        verificationRequestId: vrId,
        user: {
          id: engA.user.id,
          name: engA.user.name,
          role: "ENGINEER",
          holderId: null,
        },
        content: "Please check seal code (-2RS1 vs -2RS) and packaging integrity.",
      });
      assert.equal(engReplyDto.channel, "IN_APP");
      assert.equal(engReplyDto.deliveryStatus, "DELIVERED");
      assert.ok(engReplyDto.externalMessageId);

      const newCallsC = mockCalls.slice(callsBeforeC);
      assert.equal(newCallsC.length, 1);
      assert.ok(String(newCallsC[0].body.text).includes(vrRef));
      assert.ok(String(newCallsC[0].body.text).includes("-2RS1"));
      const engTgMessageId = Number(engReplyDto.externalMessageId);

      // Scenario B: Holder replies through Telegram (reply_to_message) -> Engineer sees it in-app + unread notification
      const updB = nextUpdateId();
      const parsedReply = parseTelegramUpdate({
        update_id: updB,
        message: {
          message_id: 9001,
          from: { id: Number(tgUserA), username: "bidir_holder_a", first_name: "Bidir" },
          chat: { id: Number(chatA), type: "private" },
          text: "Checked bin B: 6 units are -2RS1 in sealed SKF boxes.",
          reply_to_message: { message_id: engTgMessageId },
        },
      });
      assert.ok(parsedReply);
      const resB = await deliverTelegramWebhookUpdate(db, parsedReply, makeConfig());
      assert.equal(resB.kind, "processed");

      // Scenario F: Duplicate Telegram webhook update -> no duplicate message or side effects
      const dupB = await deliverTelegramWebhookUpdate(db, parsedReply, makeConfig());
      assert.equal(dupB.kind, "duplicate");

      const engUnread = await countUnreadVerifications(db, {
        id: engA.user.id,
        role: "ENGINEER",
        holderId: null,
      });
      assert.ok(engUnread.unreadMessages >= 1);

      const engQueue = await engA.api("/api/verifications");
      assert.equal(engQueue.status, 200);
      const engItem = engQueue.body.data.find((x: { id: string }) => x.id === vrId);
      assert.ok(engItem);
      assert.ok(engItem.unreadCount >= 1);
      const tgHolderMsg = engItem.messages.find(
        (m: { channel: string; externalUpdateId: string | null }) =>
          m.channel === "TELEGRAM" && m.externalUpdateId === String(updB),
      );
      assert.ok(tgHolderMsg, "Engineer sees Holder Telegram reply in unified timeline");
      assert.equal(tgHolderMsg.senderRole, "HOLDER");
      assert.equal(tgHolderMsg.deliveryStatus, "DELIVERED");

      // Clear unread via API
      const readRes = await engA.api(`/api/verifications/${vrId}/read`, { method: "POST" });
      assert.equal(readRes.status, 200, readRes.text);
      assert.equal(readRes.body.data.unreadCount, 0);

      // Scenario D: Holder also replies through SpareAid web app -> Engineer sees both channels chronologically
      const holdNoteRes = await holdA.api(`/api/verifications/${vrId}/messages`, {
        method: "POST",
        body: JSON.stringify({ content: "Uploading lot batch #SKF-992 via web portal too." }),
      });
      assert.equal(holdNoteRes.status, 201, holdNoteRes.text);
      assert.equal(holdNoteRes.body.data.channel, "IN_APP");

      // Scenario I: Telegram verification callback (Unavailable / Needs Clarification / Confirm) -> status & history synced
      // Test Needs Clarification callback + free-text clarification reply
      const updClarify = nextUpdateId();
      const clarifyCb = parseTelegramUpdate({
        update_id: updClarify,
        callback_query: {
          id: `cb-${updClarify}`,
          from: { id: Number(tgUserA), username: "bidir_holder_a", first_name: "Bidir" },
          message: { message_id: tgInitialMessageId, chat: { id: Number(chatA), type: "private" } },
          data: `vr:h:${vrId}`,
        },
      });
      assert.ok(clarifyCb);
      const clarifyRes = await deliverTelegramWebhookUpdate(db, clarifyCb, makeConfig());
      assert.equal(clarifyRes.kind, "processed");

      const afterClarify = await db.verificationRequest.findUniqueOrThrow({ where: { id: vrId } });
      assert.equal(afterClarify.status, "NEEDS_CLARIFICATION");

      // Holder sends follow-up clarification message in Telegram (open thread fallback)
      const updFollowup = nextUpdateId();
      const followupUpdate = parseTelegramUpdate({
        update_id: updFollowup,
        message: {
          message_id: 9002,
          from: { id: Number(tgUserA), username: "bidir_holder_a", first_name: "Bidir" },
          chat: { id: Number(chatA), type: "private" },
          text: "Do you need 2RS1 high-temp grease or standard?",
        },
      });
      assert.ok(followupUpdate);
      const followupRes = await deliverTelegramWebhookUpdate(db, followupUpdate, makeConfig());
      assert.equal(followupRes.kind, "processed");

      const finalEngQueue = await engA.api("/api/verifications");
      const finalEngVr = finalEngQueue.body.data.find((x: { id: string }) => x.id === vrId);
      assert.equal(finalEngVr.status, "NEEDS_CLARIFICATION");
      const timelineChannels = finalEngVr.messages.map((m: { channel: string }) => m.channel);
      assert.ok(timelineChannels.includes("IN_APP"));
      assert.ok(timelineChannels.includes("TELEGRAM"));

      // Reserved stock remains untouched across all messages and clarification!
      const itemAfter = await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
      assert.equal(itemAfter.reservedQuantity, 2);
    } finally {
      restore();
    }
  });

  it("Scenario E: Outbound Telegram failure preserves in-app message and recovers cleanly via transactional outbox", async () => {
    const restore = withEnv({
      TELEGRAM_BOT_TOKEN: "123456:mock-bidir-token",
      TELEGRAM_BOT_USERNAME: "spareaid_bidir_bot",
      TELEGRAM_API_BASE_URL: mockBaseUrl,
      TELEGRAM_MAX_SEND_ATTEMPTS: "1",
      TELEGRAM_RETRY_DELAY_MS: "1",
    });

    try {
      const { item, reqRow } = await seedPair("OUTBOX");
      // First create VR while Telegram is UP
      const createdVr = await createVerificationRequest(db, {
        requestId: reqRow.id,
        inventoryItemId: item.id,
        actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
      });
      const vrId = createdVr.verification.id;
      created.verificationIds.push(vrId);

      // Now simulate Telegram outage
      mockFailMode = true;
      const msgDuringOutage = await postVerificationMessage(db, {
        verificationRequestId: vrId,
        user: {
          id: engA.user.id,
          name: engA.user.name,
          role: "ENGINEER",
          holderId: null,
        },
        content: "Urgent line stoppage: confirm pallet barcode.",
      });

      // Original message must still succeed and remain visible in timeline!
      assert.equal(msgDuringOutage.channel, "IN_APP");
      assert.equal(msgDuringOutage.deliveryStatus, "FAILED");

      const outboxPending = await db.telegramOutbox.findUnique({
        where: { verificationMessageId: msgDuringOutage.id },
      });
      assert.ok(outboxPending);
      assert.equal(outboxPending.status, "PENDING"); // scheduled for bounded retry (attempts=1 < maxAttempts=5)
      assert.equal(outboxPending.attempts, 1);

      // Telegram recovers -> outbox flush succeeds ONCE and upgrades deliveryStatus to DELIVERED
      mockFailMode = false;
      const callsBeforeFlush = mockCalls.length;
      const flush1 = await flushTelegramOutbox(db, {
        outboxId: outboxPending.id,
        config: makeConfig(),
        ignoreBackoff: true,
      });
      assert.equal(flush1.sent, 1);
      assert.equal(mockCalls.length - callsBeforeFlush, 1);

      // Duplicate flush sends NOTHING
      const flush2 = await flushTelegramOutbox(db, {
        outboxId: outboxPending.id,
        config: makeConfig(),
        ignoreBackoff: true,
      });
      assert.equal(flush2.attempted, 0);
      assert.equal(mockCalls.length - callsBeforeFlush, 1);

      const upgradedMsg = await db.verificationMessage.findUniqueOrThrow({
        where: { id: msgDuringOutage.id },
      });
      assert.equal(upgradedMsg.deliveryStatus, "DELIVERED");
      assert.ok(upgradedMsg.externalMessageId);
    } finally {
      mockFailMode = false;
      restore();
    }
  });

  it("Scenario G & Rate Limit: Rejects unauthorized Telegram accounts, cross-tenant API access, and rapid spam", async () => {
    const restore = withEnv({
      TELEGRAM_BOT_TOKEN: "123456:mock-bidir-token",
      TELEGRAM_BOT_USERNAME: "spareaid_bidir_bot",
      TELEGRAM_API_BASE_URL: mockBaseUrl,
      TELEGRAM_MAX_SEND_ATTEMPTS: "1",
      TELEGRAM_RETRY_DELAY_MS: "1",
      VERIFICATION_MESSAGE_MAX_PER_MINUTE: "3",
    });

    try {
      const { item, reqRow } = await seedPair("SEC");
      const createdVr = await createVerificationRequest(db, {
        requestId: reqRow.id,
        inventoryItemId: item.id,
        actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
      });
      const vrId = createdVr.verification.id;
      const vrRef = createdVr.verification.reference;
      created.verificationIds.push(vrId);

      // 1. Unlinked Telegram account cannot inject message
      const unlinkedUpdate = parseTelegramUpdate({
        update_id: nextUpdateId(),
        message: {
          message_id: 9101,
          from: { id: 99999911, username: "intruder", first_name: "Intruder" },
          chat: { id: 99999911, type: "private" },
          text: `/reply ${vrRef} Forged stock message`,
        },
      });
      assert.ok(unlinkedUpdate);
      await deliverTelegramWebhookUpdate(db, unlinkedUpdate, makeConfig());

      // 2. Linked Holder B cannot target Holder A's verification via /reply V-REF or callback
      const crossReplyUpdate = parseTelegramUpdate({
        update_id: nextUpdateId(),
        message: {
          message_id: 9102,
          from: { id: Number(tgUserB), username: "bidir_holder_b", first_name: "HolderB" },
          chat: { id: Number(chatB), type: "private" },
          text: `/reply ${vrRef} Cross-tenant hijack attempt`,
        },
      });
      assert.ok(crossReplyUpdate);
      await deliverTelegramWebhookUpdate(db, crossReplyUpdate, makeConfig());

      const crossCallback = parseTelegramUpdate({
        update_id: nextUpdateId(),
        callback_query: {
          id: "cb-cross-1",
          from: { id: Number(tgUserB), username: "bidir_holder_b", first_name: "HolderB" },
          message: { message_id: 9102, chat: { id: Number(chatB), type: "private" } },
          data: `vr:u:${vrId}`,
        },
      });
      assert.ok(crossCallback);
      await deliverTelegramWebhookUpdate(db, crossCallback, makeConfig());

      // Neither intruder nor Holder B polluted Holder A's VerificationRequest!
      const msgs = await db.verificationMessage.findMany({ where: { verificationRequestId: vrId } });
      assert.equal(msgs.some((m) => m.content.includes("hijack") || m.content.includes("Forged")), false);

      // Cross-tenant HTTP /read & /messages rejected
      const anonRead = await anon(`/api/verifications/${vrId}/read`, { method: "POST" });
      assert.equal(anonRead.status, 401);
      const crossReadEng = await engB.api(`/api/verifications/${vrId}/read`, { method: "POST" });
      assert.equal(crossReadEng.status, 403);
      const crossReadHold = await holdB.api(`/api/verifications/${vrId}/read`, { method: "POST" });
      assert.equal(crossReadHold.status, 403);

      // Webhook HTTP endpoint rejects bad secret (401)
      const badSecretRes = await fetch(`${BASE_URL}/api/telegram/webhook`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-telegram-bot-api-secret-token": "wrong-secret-000000",
        },
        body: JSON.stringify({ update_id: 1 }),
      });
      // Either 401 (secret configured) or 503 (secret unset in local env) is accepted fail-closed
      assert.ok([401, 503].includes(badSecretRes.status));
      void WEBHOOK_SECRET;

      // 3. Rate limit enforced on rapid message submission (limit=3/min in a fresh window)
      const rateLimitNow = new Date(Date.now() + 180_000);
      for (let i = 0; i < 3; i++) {
        await postVerificationMessage(db, {
          verificationRequestId: vrId,
          user: { id: holdA.user.id, name: holdA.user.name, role: "HOLDER", holderId: holderAId },
          content: `Rate limit probe #${i + 1}`,
          now: rateLimitNow,
        });
      }
      await assert.rejects(
        () =>
          postVerificationMessage(db, {
            verificationRequestId: vrId,
            user: { id: holdA.user.id, name: holdA.user.name, role: "HOLDER", holderId: holderAId },
            content: "Rate limit probe #4 (should block)",
            now: rateLimitNow,
          }),
        (err: unknown) =>
          err instanceof VerificationServiceError && err.status === 429 && err.code === "RATE_LIMITED",
      );
    } finally {
      restore();
    }
  });

  it("Scenario H: Telegram completely unavailable (unset token) keeps SpareAid fully operational", async () => {
    const restore = withEnv({
      TELEGRAM_BOT_TOKEN: undefined,
      TELEGRAM_BOT_USERNAME: undefined,
    });

    try {
      const { item, reqRow } = await seedPair("NOTG", 1);
      const createdVr = await createVerificationRequest(db, {
        requestId: reqRow.id,
        inventoryItemId: item.id,
        actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
      });
      const vrId = createdVr.verification.id;
      created.verificationIds.push(vrId);

      assert.equal(createdVr.channel, "in_app");
      assert.equal(createdVr.sent, false);

      const engMsg = await postVerificationMessage(db, {
        verificationRequestId: vrId,
        user: { id: engA.user.id, name: engA.user.name, role: "ENGINEER", holderId: null },
        content: "Checking in-app even without Telegram.",
      });
      assert.equal(engMsg.deliveryStatus, "IN_APP_ONLY");

      const answer = await submitInAppVerificationResponse(db, {
        verificationRequestId: vrId,
        responderUser: {
          id: holdA.user.id,
          email: holdA.user.email,
          name: holdA.user.name,
          role: "HOLDER",
          holderId: holderAId,
        },
        outcome: "CONFIRMED",
        confirmedDesignation: item.designation,
        confirmedQuantity: 5,
        confirmedCondition: "NEW",
        note: "Confirmed cleanly without Telegram.",
      });
      assert.equal(answer.status, "CONFIRMED");
      assert.equal(answer.confirmedQuantity, 5);

      const dbItem = await db.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
      assert.equal(dbItem.physicallyVerifiedQuantity, 5);
      assert.equal(dbItem.reservedQuantity, 1);
    } finally {
      restore();
    }
  });
});
