/**
 * Telegram-independent verification, shared communication timeline,
 * authorization, and concurrency tests against real PostgreSQL + live API server.
 *
 * Precondition for HTTP routes: start server on TEST_BASE_URL without requiring
 * TELEGRAM_BOT_TOKEN (or verify service-level Telegram-disabled operation too).
 */

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  createVerificationRequest,
  postVerificationMessage,
  submitInAppVerificationResponse,
  VerificationServiceError,
} from "../src/lib/verification/service.ts";
import {
  deliverTelegramWebhookUpdate,
  parseTelegramUpdate,
} from "../src/lib/telegram/webhook.ts";
import type { TelegramConfig } from "../src/lib/telegram/config.ts";
import {
  apiClient,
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
};

const anon = apiClient();
let engA: Awaited<ReturnType<typeof createIdentity>>;
let engB: Awaited<ReturnType<typeof createIdentity>>;
let holdA: Awaited<ReturnType<typeof createIdentity>>;
let holdB: Awaited<ReturnType<typeof createIdentity>>;
let holderAId = "";
let holderBId = "";

let failingTelegramServer: http.Server;
let failingTelegramBaseUrl = "";

async function seedPair(tag: string, reservedQty = 0) {
  const item = await db.inventoryItem.create({
    data: {
      holderId: holderAId,
      designation: "6207-2RS",
      normalizedDesignation: "6207-2RS",
      manufacturer: `SKF-${tag}`,
      boreMm: 35,
      outerDiameterMm: 72,
      widthMm: 17,
      condition: "NEW",
      recordedQuantity: 8,
      confirmedQuantity: 8,
      reservedQuantity: reservedQty,
      physicallyVerifiedQuantity: null,
    },
  });
  created.inventoryIds.push(item.id);

  const reqRow = await db.spareRequest.create({
    data: {
      reference: `SR-IA-${tag}-${RUN}`.slice(0, 32),
      requesterId: engA.user.id,
      designation: "6207-2RS",
      normalizedDesignation: "6207-2RS",
      manufacturer: `SKF-${tag}`,
      boreMm: 35,
      outerDiameterMm: 72,
      widthMm: 17,
      quantity: 3,
      urgency: "PLANNED_MAINTENANCE",
    },
  });
  created.requestIds.push(reqRow.id);

  return { item, reqRow };
}

before(async () => {
  failingTelegramServer = http.createServer((_req, res) => {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, description: "Simulated Telegram outage" }));
  });
  await new Promise<void>((resolve) => {
    failingTelegramServer.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = failingTelegramServer.address();
  assert.ok(addr && typeof addr === "object");
  failingTelegramBaseUrl = `http://127.0.0.1:${addr.port}`;

  const hA = await db.holder.create({
    data: { code: `IA-${RUN_NUM}`.slice(0, 32), name: "InApp Holder A", active: true },
  });
  const hB = await db.holder.create({
    data: { code: `IB-${RUN_NUM}`.slice(0, 32), name: "InApp Holder B", active: true },
  });
  holderAId = hA.id;
  holderBId = hB.id;
  created.holderIds.push(hA.id, hB.id);

  engA = await createIdentity(db, {
    email: `inapp.enga.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "InApp Engineer A",
    role: "ENGINEER",
  });
  engB = await createIdentity(db, {
    email: `inapp.engb.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "InApp Engineer B",
    role: "ENGINEER",
  });
  holdA = await createIdentity(db, {
    email: `inapp.holda.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "InApp Holder User A",
    role: "HOLDER",
    holderId: hA.id,
  });
  holdB = await createIdentity(db, {
    email: `inapp.holdb.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "InApp Holder User B",
    role: "HOLDER",
    holderId: hB.id,
  });
  for (const acc of [engA, engB, holdA, holdB]) {
    created.userIds.push(acc.user.id);
    created.authUserIds.push(acc.authUser.id);
  }
});

after(async () => {
  if (created.verificationIds.length > 0) {
    await db.auditLog.deleteMany({
      where: { entityType: "VerificationRequest", entityId: { in: created.verificationIds } },
    }).catch(() => {});
    await db.verificationMessage.deleteMany({
      where: { verificationRequestId: { in: created.verificationIds } },
    }).catch(() => {});
    await db.verificationResponse.deleteMany({
      where: { verificationRequestId: { in: created.verificationIds } },
    }).catch(() => {});
    await db.verificationRequest.deleteMany({
      where: { id: { in: created.verificationIds } },
    }).catch(() => {});
  }
  if (created.inventoryIds.length > 0) {
    await db.auditLog.deleteMany({
      where: { entityType: "InventoryItem", entityId: { in: created.inventoryIds } },
    }).catch(() => {});
    await db.inventoryItem.deleteMany({
      where: { id: { in: created.inventoryIds } },
    }).catch(() => {});
  }
  if (created.requestIds.length > 0) {
    await db.spareRequest.deleteMany({
      where: { id: { in: created.requestIds } },
    }).catch(() => {});
  }
  if (created.telegramUpdateIds.length > 0) {
    await db.telegramUpdate.deleteMany({
      where: { updateId: { in: created.telegramUpdateIds } },
    }).catch(() => {});
  }
  await db.telegramAccountLink.deleteMany({
    where: { holderId: { in: created.holderIds } },
  }).catch(() => {});
  await cleanupIdentities(db, created);
  if (created.holderIds.length > 0) {
    await db.holder.deleteMany({ where: { id: { in: created.holderIds } } }).catch(() => {});
  }
  await db.$disconnect();
  await new Promise<void>((resolve) => failingTelegramServer.close(() => resolve()));
});

describe("Telegram-independent physical verification", () => {
  it("1. creates VerificationRequest without Telegram config or holder Telegram link", async () => {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_WEBHOOK_SECRET;

    try {
      const { item, reqRow } = await seedPair("NOTG");
      const res = await createVerificationRequest(db, {
        requestId: reqRow.id,
        inventoryItemId: item.id,
        actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
      });
      created.verificationIds.push(res.verification.id);

      assert.equal(res.sent, false);
      assert.equal(res.reused, false);
      assert.equal(res.channel, "in_app");
      assert.equal(res.verification.status, "PENDING");
      assert.equal(res.verification.deliveryStatus, "NOT_SENT");
      assert.equal(res.verification.messages.length, 1);
      assert.equal(res.verification.messages[0].channel, "IN_APP");
      assert.equal(res.verification.messages[0].deliveryStatus, "IN_APP_ONLY");

      // Reusing active in-app check does not fail or create duplicate rows
      const reuse = await createVerificationRequest(db, {
        requestId: reqRow.id,
        inventoryItemId: item.id,
        actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
      });
      assert.equal(reuse.reused, true);
      assert.equal(reuse.sent, false);
      assert.equal(reuse.verification.id, res.verification.id);
    } finally {
      if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevSecret !== undefined) process.env.TELEGRAM_WEBHOOK_SECRET = prevSecret;
    }
  });

  it("2. persists in-app VerificationRequest even if Telegram delivery fails", async () => {
    const prevToken = process.env.TELEGRAM_BOT_TOKEN;
    const prevUrl = process.env.TELEGRAM_API_BASE_URL;
    const prevDelay = process.env.TELEGRAM_RETRY_DELAY_MS;
    const prevAttempts = process.env.TELEGRAM_MAX_SEND_ATTEMPTS;

    process.env.TELEGRAM_BOT_TOKEN = "123:mock-token";
    process.env.TELEGRAM_API_BASE_URL = failingTelegramBaseUrl;
    process.env.TELEGRAM_RETRY_DELAY_MS = "1";
    process.env.TELEGRAM_MAX_SEND_ATTEMPTS = "1";

    const link = await db.telegramAccountLink.create({
      data: {
        holderId: holderAId,
        telegramChatId: `888${RUN_NUM}`,
        telegramUserId: `888${RUN_NUM}`,
        telegramUsername: "fail_tg_test",
        linkedById: holdA.user.id,
      },
    });

    try {
      const { item, reqRow } = await seedPair("TGFAIL");
      const res = await createVerificationRequest(db, {
        requestId: reqRow.id,
        inventoryItemId: item.id,
        actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
      });
      created.verificationIds.push(res.verification.id);

      assert.equal(res.sent, false);
      assert.equal(res.channel, "in_app");
      assert.ok(res.notificationWarning);
      assert.equal(res.verification.status, "PENDING");
      assert.equal(res.verification.deliveryStatus, "FAILED");
      assert.equal(res.verification.messages.length, 2);
      assert.equal(res.verification.messages[1].channel, "TELEGRAM");
      assert.equal(res.verification.messages[1].deliveryStatus, "FAILED");
    } finally {
      await db.telegramAccountLink.delete({ where: { id: link.id } }).catch(() => {});
      if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = prevToken;
      if (prevUrl === undefined) delete process.env.TELEGRAM_API_BASE_URL;
      else process.env.TELEGRAM_API_BASE_URL = prevUrl;
      if (prevDelay === undefined) delete process.env.TELEGRAM_RETRY_DELAY_MS;
      else process.env.TELEGRAM_RETRY_DELAY_MS = prevDelay;
      if (prevAttempts === undefined) delete process.env.TELEGRAM_MAX_SEND_ATTEMPTS;
      else process.env.TELEGRAM_MAX_SEND_ATTEMPTS = prevAttempts;
    }
  });

  it("3 & 4. handles full in-app verification workflow, authorization, reservedQuantity safety, and plain notes via live API", async () => {
    const { item, reqRow } = await seedPair("LIVE", 2);

    // Engineer creates verification via HTTP API without Telegram link
    const createdHttp = await engA.api(`/api/requests/${reqRow.id}/verifications`, {
      method: "POST",
      body: JSON.stringify({ inventoryItemId: item.id }),
    });
    assert.equal(createdHttp.status, 201, createdHttp.text);
    const vrId = createdHttp.body.data.verification.id;
    created.verificationIds.push(vrId);
    assert.equal(createdHttp.body.data.verification.status, "PENDING");

    // Holder A sees incoming verification in /api/verifications; Holder B does not
    const listHoldA = await holdA.api("/api/verifications");
    const listHoldB = await holdB.api("/api/verifications");
    assert.equal(listHoldA.status, 200);
    assert.equal(listHoldB.status, 200);
    assert.ok(listHoldA.body.data.some((v: { id: string }) => v.id === vrId));
    assert.equal(listHoldB.body.data.some((v: { id: string }) => v.id === vrId), false);

    // Authorization checks on /respond and /messages
    const anonRespond = await anon(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({ outcome: "UNAVAILABLE" }),
    });
    assert.equal(anonRespond.status, 401);

    const engRespond = await engA.api(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({ outcome: "UNAVAILABLE" }),
    });
    assert.equal(engRespond.status, 403);

    const holdBRespond = await holdB.api(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({ outcome: "UNAVAILABLE" }),
    });
    assert.equal(holdBRespond.status, 403);

    const engBMsg = await engB.api(`/api/verifications/${vrId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content: "Cross engineer intrusion" }),
    });
    assert.equal(engBMsg.status, 403);

    const holdBMsg = await holdB.api(`/api/verifications/${vrId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content: "Cross holder intrusion" }),
    });
    assert.equal(holdBMsg.status, 403);

    // Plain message from owning Engineer & Holder appends to timeline WITHOUT modifying stock
    const engNote = await engA.api(`/api/verifications/${vrId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content: "Please check bearing shield marking on shelf." }),
    });
    assert.equal(engNote.status, 201, engNote.text);

    const holdNote = await holdA.api(`/api/verifications/${vrId}/messages`, {
      method: "POST",
      body: JSON.stringify({ content: "Checking bin B4 now, qty looks intact." }),
    });
    assert.equal(holdNote.status, 201, holdNote.text);

    const itemAfterNotes = await db.inventoryItem.findUnique({ where: { id: item.id } });
    assert.equal(itemAfterNotes?.physicallyVerifiedQuantity, null, "Plain messages must never verify stock");
    assert.equal(itemAfterNotes?.reservedQuantity, 2);

    // Validation guards: mismatched designation rejected (422), below-reserved qty rejected (409), UNAVAILABLE while reserved blocked (409)
    const badDesig = await holdA.api(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({
        outcome: "CONFIRMED",
        confirmedDesignation: "6309-ZZ",
        confirmedQuantity: 5,
        confirmedCondition: "NEW",
      }),
    });
    assert.equal(badDesig.status, 422, badDesig.text);

    const belowReserved = await holdA.api(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({
        outcome: "PARTIALLY_AVAILABLE",
        confirmedDesignation: item.designation,
        confirmedQuantity: 1,
        confirmedCondition: "NEW",
      }),
    });
    assert.equal(belowReserved.status, 409, belowReserved.text);

    const unavailableReserved = await holdA.api(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({ outcome: "UNAVAILABLE" }),
    });
    assert.equal(unavailableReserved.status, 409, unavailableReserved.text);

    // Valid in-app CONFIRMED response succeeds (200)
    const confirmRes = await holdA.api(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({
        outcome: "CONFIRMED",
        confirmedDesignation: item.designation,
        confirmedQuantity: 6,
        confirmedCondition: "NEW",
        note: "Counted 6 sealed boxes in bin B4.",
      }),
    });
    assert.equal(confirmRes.status, 200, confirmRes.text);
    assert.equal(confirmRes.body.data.status, "CONFIRMED");
    assert.equal(confirmRes.body.data.responseSource, "in_app");
    assert.equal(confirmRes.body.data.confirmedQuantity, 6);
    assert.equal(confirmRes.body.data.messages.length, 4); // request + 2 notes + holder final response

    // Duplicate response rejected cleanly (409)
    const dupRes = await holdA.api(`/api/verifications/${vrId}/respond`, {
      method: "POST",
      body: JSON.stringify({
        outcome: "CONFIRMED",
        confirmedDesignation: item.designation,
        confirmedQuantity: 5,
        confirmedCondition: "NEW",
      }),
    });
    assert.equal(dupRes.status, 409, dupRes.text);

    // Database consistency: confirmedQuantity=6, physicallyVerifiedQuantity=6, reservedQuantity=2 (untouched!)
    const updatedItem = await db.inventoryItem.findUnique({ where: { id: item.id } });
    assert.equal(updatedItem?.confirmedQuantity, 6);
    assert.equal(updatedItem?.physicallyVerifiedQuantity, 6);
    assert.equal(updatedItem?.reservedQuantity, 2);

    const vrResponseRow = await db.verificationResponse.findUnique({
      where: { verificationRequestId: vrId },
    });
    assert.equal(vrResponseRow?.source, "in_app");
    assert.equal(vrResponseRow?.responderUserId, holdA.user.id);
    assert.equal(vrResponseRow?.responderTelegramUserId, null);

    // Engineer sees updated verification status in /api/verifications AND /api/requests/[id]/matches
    const engVerifications = await engA.api("/api/verifications");
    const found = engVerifications.body.data.find((v: { id: string }) => v.id === vrId);
    assert.equal(found.status, "CONFIRMED");
    assert.equal(found.confirmedQuantity, 6);
    assert.equal(found.messages.length, 4);

    // Release reservedQuantity cleanly before teardown
    await db.inventoryItem.update({ where: { id: item.id }, data: { reservedQuantity: 0 } });
    const matches = await engA.api(`/api/requests/${reqRow.id}/matches`);
    assert.equal(matches.status, 200);
    const matchEntry = matches.body.data.tiers.matches.find(
      (m: { inventoryItemId: string }) => m.inventoryItemId === item.id,
    );
    assert.equal(matchEntry.verification.status, "CONFIRMED");
    assert.equal(matchEntry.verification.confirmedQuantity, 6);
  });

  it("5. prevents double finalization under concurrent in-app submissions and mixed in-app + Telegram race", async () => {
    const { item, reqRow } = await seedPair("CONC");
    const createdVr = await createVerificationRequest(db, {
      requestId: reqRow.id,
      inventoryItemId: item.id,
      actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
    });
    const vrId = createdVr.verification.id;
    created.verificationIds.push(vrId);

    // Race two in-app submissions concurrently
    const [a, b] = await Promise.allSettled([
      submitInAppVerificationResponse(db, {
        verificationRequestId: vrId,
        responderUser: {
          id: holdA.user.id,
          name: holdA.user.name,
          email: holdA.user.email,
          role: "HOLDER",
          holderId: holderAId,
        },
        outcome: "CONFIRMED",
        confirmedDesignation: item.designation,
        confirmedQuantity: 5,
        confirmedCondition: "NEW",
      }),
      submitInAppVerificationResponse(db, {
        verificationRequestId: vrId,
        responderUser: {
          id: holdA.user.id,
          name: holdA.user.name,
          email: holdA.user.email,
          role: "HOLDER",
          holderId: holderAId,
        },
        outcome: "PARTIALLY_AVAILABLE",
        confirmedDesignation: item.designation,
        confirmedQuantity: 2,
        confirmedCondition: "USED",
      }),
    ]);

    const fulfilled = [a, b].filter((r) => r.status === "fulfilled");
    const rejected = [a, b].filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0].reason instanceof VerificationServiceError);
    assert.equal(rejected[0].reason.status, 409);

    assert.equal(
      await db.verificationResponse.count({ where: { verificationRequestId: vrId } }),
      1,
    );

    // Also test shared timeline when both IN_APP note and TELEGRAM update touch a VerificationRequest
    const { item: item2, reqRow: reqRow2 } = await seedPair("MIXED");
    const vr2 = await createVerificationRequest(db, {
      requestId: reqRow2.id,
      inventoryItemId: item2.id,
      actor: { id: engA.user.id, name: engA.user.name, role: "ENGINEER" },
    });
    created.verificationIds.push(vr2.verification.id);

    await postVerificationMessage(db, {
      verificationRequestId: vr2.verification.id,
      user: { id: engA.user.id, name: engA.user.name, role: "ENGINEER", holderId: null },
      content: "Check batch number via Telegram or web.",
    });

    const tgChat = `777${RUN_NUM}`;
    const link = await db.telegramAccountLink.create({
      data: {
        holderId: holderAId,
        telegramChatId: tgChat,
        telegramUserId: tgChat,
        telegramUsername: "mixed_tg",
        linkedById: holdA.user.id,
      },
    });
    const updateId = 8_500_000_000 + Math.floor(Math.random() * 100_000);
    created.telegramUpdateIds.push(BigInt(updateId));

    const tgCfg: TelegramConfig = {
      botToken: "123:mock",
      botUsername: "spareaid_test",
      apiBaseUrl: failingTelegramBaseUrl,
      timeoutMs: 1000,
      maxSendAttempts: 1,
      retryDelayMs: 1,
      linkTtlMinutes: 10,
      verificationTtlMinutes: 120,
      maxUpdatesPerMinute: 100,
      linkTokensPerTenMinutes: 50,
    };

    const parsedTg = parseTelegramUpdate({
      update_id: updateId,
      callback_query: {
        id: `cb_${RUN}`,
        from: { id: Number(tgChat), is_bot: false, first_name: "Mixed" },
        message: { message_id: 1, chat: { id: Number(tgChat), type: "private" } },
        data: `vr:u:${vr2.verification.id}`,
      },
    });
    assert.ok(parsedTg);
    const tgResult = await deliverTelegramWebhookUpdate(db, parsedTg, tgCfg);
    assert.equal(tgResult.kind, "processed");

    await db.telegramAccountLink.delete({ where: { id: link.id } }).catch(() => {});

    const msgs = await db.verificationMessage.findMany({
      where: { verificationRequestId: vr2.verification.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const channels = msgs.map((m) => m.channel);
    assert.ok(channels.includes("IN_APP"), "shared timeline has IN_APP messages");
    assert.ok(channels.includes("TELEGRAM"), "shared timeline has TELEGRAM response");
  });
});
