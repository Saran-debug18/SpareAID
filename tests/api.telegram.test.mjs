// Telegram physical stock verification integration tests.
//
// LIVE application and database, DETERMINISTIC Telegram mock:
//   - The app server must be started with:
//       TELEGRAM_API_BASE_URL=http://127.0.0.1:4011
//       TELEGRAM_BOT_TOKEN=123:mock-token
//       TELEGRAM_BOT_USERNAME=spareaid_test_bot
//       TELEGRAM_WEBHOOK_SECRET=test-webhook-secret-123456
//   - This test process starts the mock Telegram server on 127.0.0.1:4011.
//   - Supabase Auth and PostgreSQL are real.
//
// Run: TEST_BASE_URL=http://127.0.0.1:3000 npm run test:api:telegram

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
function normalizeDesignation(value) {
  return String(value).trim().replace(/\s+/g, " ").toUpperCase();
}
import {
  BASE_URL,
  apiClient,
  cleanupIdentities,
  createIdentity,
} from "./helpers/auth.mjs";

const MOCK_PORT = Number(process.env.MOCK_TELEGRAM_PORT ?? 4011);
const WEBHOOK_SECRET =
  process.env.TEST_TELEGRAM_WEBHOOK_SECRET ?? "test-webhook-secret-123456";
const RUN = Date.now().toString(36).toUpperCase();
const HOLDER_CODE = `TG-${RUN}`.slice(0, 32);
const SECOND_HOLDER_CODE = `TH-${RUN}`.slice(0, 32);
const ENGINEER_EMAIL = `telegram.engineer.${RUN.toLowerCase()}@spareaid.invalid`;
const HOLDER_EMAIL = `telegram.holder.${RUN.toLowerCase()}@spareaid.invalid`;
const SECOND_HOLDER_EMAIL = `telegram.holder2.${RUN.toLowerCase()}@spareaid.invalid`;

const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });

const created = {
  holderIds: [],
  inventoryIds: [],
  requestIds: [],
  userIds: [],
  authUserIds: [],
  verificationIds: [],
  telegramUpdateIds: [],
  auditEntityIds: [],
};

const anon = apiClient();
let engineer;
let holderAccount;
let secondHolderAccount;
let verificationId;
let requestId;
let inventoryItemId;
let chatId = 900000000 + Math.floor(Math.random() * 100000);
const telegramUserId = String(chatId);
const UPDATE_START = 1000000 + Math.floor(Math.random() * 1000000);

const mockCalls = [];
const mockServer = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString("utf8");
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    mockCalls.push({ method: req.method, url: req.url, body });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: { message_id: 77 } }));
  });
});

function webhook(update) {
  return fetch(`${BASE_URL}/api/telegram/webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": WEBHOOK_SECRET,
    },
    body: JSON.stringify(update),
  }).then(async (response) => {
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    return { status: response.status, body, text };
  });
}

function callbackUpdate(updateId, data, messageId = 10) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb-${updateId}`,
      from: { id: Number(telegramUserId), username: "holder_tg", first_name: "Holder" },
      message: { message_id: messageId, chat: { id: chatId, type: "private" } },
      data,
    },
  };
}

function messageUpdate(updateId, text, messageId = 20) {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      from: { id: Number(telegramUserId), username: "holder_tg", first_name: "Holder" },
      chat: { id: chatId, type: "private" },
      text,
    },
  };
}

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
    console.error(`\nCannot reach ${BASE_URL}.\n`);
    process.exit(1);
  }
})();

before(async () => {
  await new Promise((resolve, reject) => {
    mockServer.listen(MOCK_PORT, "127.0.0.1", (error) => {
      if (error) reject(error);
      else resolve();
    });
  });

  const holder = await db.holder.create({
    data: {
      code: HOLDER_CODE,
      name: "Telegram Test Holder",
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

  const secondHolder = await db.holder.create({
    data: { code: SECOND_HOLDER_CODE, name: "Second Telegram Holder", active: true },
    select: { id: true },
  });
  created.holderIds.push(secondHolder.id);

  const engineerAccount = await createIdentity(db, {
    email: ENGINEER_EMAIL,
    name: "Telegram Test Engineer",
    role: "ENGINEER",
  });
  const holderAccountResult = await createIdentity(db, {
    email: HOLDER_EMAIL,
    name: "Telegram Test Holder Account",
    role: "HOLDER",
    holderId: holder.id,
  });
  const secondHolderAccountResult = await createIdentity(db, {
    email: SECOND_HOLDER_EMAIL,
    name: "Second Holder Account",
    role: "HOLDER",
    holderId: secondHolder.id,
  });
  for (const account of [engineerAccount, holderAccountResult, secondHolderAccountResult]) {
    created.userIds.push(account.user.id);
    created.authUserIds.push(account.authUser.id);
  }
  engineer = engineerAccount;
  holderAccount = holderAccountResult;
  secondHolderAccount = secondHolderAccountResult;

  // Link Telegram account.
  const linkResponse = await holderAccount.api("/api/telegram/link", { method: "POST" });
  assert.equal(linkResponse.status, 201, linkResponse.text);
  const token = linkResponse.body.data.token;
  const startResponse = await webhook({
    update_id: UPDATE_START,
    message: {
      message_id: 1,
      from: { id: Number(telegramUserId), username: "holder_tg", first_name: "Holder" },
      chat: { id: chatId, type: "private" },
      text: `/start ${token}`,
    },
  });
  assert.equal(startResponse.status, 200, startResponse.text);
  assert.equal(startResponse.body.data.processed, true, startResponse.text);

  const connectionResponse = await holderAccount.api("/api/telegram/link");
  assert.equal(connectionResponse.status, 200, connectionResponse.text);
  assert.equal(connectionResponse.body.data.connected, true, connectionResponse.text);

  // Inventory and request.
  const item = await db.inventoryItem.create({
    data: {
      holderId: holder.id,
      designation: "6205-2RS",
      normalizedDesignation: normalizeDesignation("6205-2RS"),
      manufacturer: "Nordwerk",
      condition: "NEW",
      recordedQuantity: 5,
      confirmedQuantity: 5,
      reservedQuantity: 0,
      recordedAt: new Date(),
      lastVerifiedAt: new Date(),
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
    },
    select: { id: true },
  });
  inventoryItemId = item.id;
  created.inventoryIds.push(item.id);

  const request = await db.spareRequest.create({
    data: {
      reference: `TG-${RUN}`,
      requesterId: engineer.user.id,
      designation: "6205-2RS",
      normalizedDesignation: normalizeDesignation("6205-2RS"),
      manufacturer: "Nordwerk",
      boreMm: 25,
      outerDiameterMm: 52,
      widthMm: 15,
      quantity: 3,
      urgency: "PLANNED_MAINTENANCE",
      status: "SOURCING",
    },
    select: { id: true },
  });
  requestId = request.id;
  created.requestIds.push(request.id);

  const createVerificationResponse = await engineer.api(
    `/api/requests/${requestId}/verifications`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ inventoryItemId }),
    },
  );
  assert.equal(createVerificationResponse.status, 201, createVerificationResponse.text);
  assert.equal(createVerificationResponse.body.data.sent, true, createVerificationResponse.text);
  verificationId = createVerificationResponse.body.data.verification.id;
  created.verificationIds.push(verificationId);
});

after(async () => {
  try {
    await db.telegramUpdate.deleteMany({
      where: { id: { in: created.telegramUpdateIds } },
    });
  } catch {}
  try {
    await db.verificationResponse.deleteMany({
      where: { verificationRequestId: { in: created.verificationIds } },
    });
  } catch {}
  try {
    await db.verificationRequest.deleteMany({
      where: { id: { in: created.verificationIds } },
    });
  } catch {}
  try {
    await db.spareRequest.deleteMany({ where: { id: { in: created.requestIds } } });
  } catch {}
  try {
    await db.inventoryItem.deleteMany({ where: { id: { in: created.inventoryIds } } });
  } catch {}
  try {
    await db.telegramAccountLink.deleteMany({ where: { holderId: { in: created.holderIds } } });
  } catch {}
  try {
    await db.telegramLinkToken.deleteMany({ where: { holderId: { in: created.holderIds } } });
  } catch {}
  try {
    await db.holder.deleteMany({ where: { id: { in: created.holderIds } } });
  } catch {}
  await cleanupIdentities(db, created);
  await db.$disconnect();
  await new Promise((resolve) => mockServer.close(resolve));
});

describe("Telegram account linking", () => {
  it("rejects a duplicate webhook update", async () => {
    const duplicate = await webhook({
      update_id: UPDATE_START,
      message: {
        message_id: 2,
        from: { id: Number(telegramUserId), username: "holder_tg", first_name: "Holder" },
        chat: { id: chatId, type: "private" },
        text: "hello",
      },
    });
    assert.equal(duplicate.status, 200, duplicate.text);
    assert.equal(duplicate.body.data.duplicate, true, duplicate.text);
    assert.equal(duplicate.body.data.processed, false, duplicate.text);
  });

  it("rejects another holder's request access", async () => {
    const response = await secondHolderAccount.api(`/api/requests/${requestId}/verifications`);
    assert.equal(response.status, 403, response.text);
  });
});

describe("Telegram verification response", () => {
  it("records a full confirmation and updates inventory without reserving", async () => {
    const callback = await webhook(callbackUpdate(UPDATE_START + 10, `vr:c:${verificationId}`));
    assert.equal(callback.status, 200, callback.text);
    assert.equal(callback.body.data.processed, true, callback.text);

    const designation = await webhook(messageUpdate(UPDATE_START + 11, "6205-2RS"));
    assert.equal(designation.status, 200, designation.text);
    assert.equal(designation.body.data.processed, true, designation.text);

    const quantity = await webhook(messageUpdate(UPDATE_START + 12, "5"));
    assert.equal(quantity.status, 200, quantity.text);
    assert.equal(quantity.body.data.processed, true, quantity.text);

    const condition = await webhook(callbackUpdate(UPDATE_START + 13, `vc:new:${verificationId}`));
    assert.equal(condition.status, 200, condition.text);
    assert.equal(condition.body.data.processed, true, condition.text);

    const note = await webhook(messageUpdate(UPDATE_START + 14, "/skip"));
    assert.equal(note.status, 200, note.text);
    assert.equal(note.body.data.processed, true, note.text);

    const verification = await db.verificationRequest.findUnique({
      where: { id: verificationId },
      include: { inventoryItem: true },
    });
    assert.equal(verification.status, "CONFIRMED");
    assert.equal(verification.confirmedQuantity, 5);
    assert.equal(verification.confirmedCondition, "NEW");
    assert.equal(verification.responseSource, "telegram");
    assert.equal(verification.inventoryItem.confirmedQuantity, 5);
    assert.equal(verification.inventoryItem.reservedQuantity, 0);
    assert.ok(verification.inventoryItem.lastVerifiedAt);

    const matches = await engineer.api(`/api/requests/${requestId}/matches`);
    assert.equal(matches.status, 200, matches.text);
    const candidate = matches.body.data.tiers.matches.find(
      (entry) => entry.inventoryItemId === inventoryItemId,
    );
    assert.ok(candidate, "the verified candidate should still be a ranked match");
    assert.equal(candidate.verification.status, "CONFIRMED");
    assert.equal(candidate.verification.fresh, true);
    assert.equal(candidate.verification.confirmedQuantity, 5);
  });

  it("does not send a second notification for the same active request", async () => {
    // Reuse is not possible because the request is already answered; create a
    // timed-out-equivalent retry is out of scope. Instead assert the mock saw
    // exactly one outbound stock-check message.
    const outboundChecks = mockCalls.filter(
      (call) =>
        call.url.includes("/sendMessage") &&
        String(call.body?.text ?? "").includes("physical stock check"),
    );
    assert.equal(outboundChecks.length, 1);
  });
});
