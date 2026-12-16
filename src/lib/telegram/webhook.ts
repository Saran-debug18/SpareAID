import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { normalizeDesignation } from "../normalize.ts";
import {
  buildConditionKeyboard,
  buildSkipNoteKeyboard,
  effectiveVerificationStatus,
  expireOverdueVerifications,
  finalizeVerificationResponse,
  formatTelegramIdentity,
  serializeVerificationForEngineer,
  validateReportedQuantity,
  VerificationAnswerError,
  verificationInclude,
  type VerificationRequestWithRelations,
} from "../verification/service.ts";
import {
  answerTelegramCallback,
  sendTelegramMessageWithRetry,
  type TelegramInlineKeyboard,
} from "./client.ts";
import type { TelegramConfig } from "./config.ts";
import { hashTelegramLinkToken } from "./linking.ts";

/**
 * Telegram update processing.
 *
 * Every action is tied to a linked holder through the chat and user ids from
 * the webhook update. Callback data never names a holder. A callback for a
 * verification request is rejected when the linked holder does not own that
 * request, when the request is closed or expired, or when the payload is not a
 * valid action from a live message.
 */

const telegramPersonSchema = z
  .object({
    id: z.number().int(),
    is_bot: z.boolean().optional(),
    username: z.string().max(64).optional(),
    first_name: z.string().max(120).optional(),
    last_name: z.string().max(120).optional(),
  })
  .passthrough();

const telegramChatSchema = z
  .object({
    id: z.number().int(),
    type: z.string().max(32),
  })
  .passthrough();

export const telegramUpdateSchema = z
  .object({
    update_id: z.number().int().nonnegative(),
    message: z
      .object({
        message_id: z.number().int().optional(),
        from: telegramPersonSchema.optional(),
        chat: telegramChatSchema.optional(),
        text: z.string().max(4096).optional(),
      })
      .passthrough()
      .optional(),
    callback_query: z
      .object({
        id: z.string().min(1).max(128),
        from: telegramPersonSchema,
        message: z
          .object({
            message_id: z.number().int().optional(),
            chat: telegramChatSchema.optional(),
          })
          .passthrough()
          .optional(),
        data: z.string().max(128).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export type TelegramPerson = {
  id: string;
  username: string | null;
  displayName: string | null;
};

export type ParsedTelegramUpdate =
  | {
      updateId: number;
      kind: "message";
      chatId: string;
      chatType: string;
      person: TelegramPerson;
      text: string;
    }
  | {
      updateId: number;
      kind: "callback_query";
      chatId: string;
      chatType: string;
      person: TelegramPerson;
      callbackId: string;
      data: string;
    }
  | {
      updateId: number;
      kind: "other";
      chatId: string | null;
      personId: string | null;
    };

function displayNameOf(person: {
  first_name?: string;
  last_name?: string;
}): string | null {
  const name = [person.first_name, person.last_name]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(" ")
    .trim();
  return name ? name.slice(0, 160) : null;
}

export function parseTelegramUpdate(
  input: unknown,
): ParsedTelegramUpdate | null {
  const parsed = telegramUpdateSchema.safeParse(input);
  if (!parsed.success) return null;
  const update = parsed.data;

  if (update.callback_query) {
    const query = update.callback_query;
    const chat = query.message?.chat;
    if (query.from.is_bot) {
      return {
        updateId: update.update_id,
        kind: "other",
        chatId: chat ? String(chat.id) : null,
        personId: String(query.from.id),
      };
    }
    if (!chat || !query.data) {
      return {
        updateId: update.update_id,
        kind: "callback_query",
        chatId: chat ? String(chat.id) : "",
        chatType: chat?.type ?? "",
        person: {
          id: String(query.from.id),
          username: query.from.username ?? null,
          displayName: displayNameOf(query.from),
        },
        callbackId: query.id,
        data: "",
      };
    }
    return {
      updateId: update.update_id,
      kind: "callback_query",
      chatId: String(chat.id),
      chatType: chat.type,
      person: {
        id: String(query.from.id),
        username: query.from.username ?? null,
        displayName: displayNameOf(query.from),
      },
      callbackId: query.id,
      data: query.data,
    };
  }

  if (update.message) {
    const message = update.message;
    if (!message.from || !message.chat || message.from.is_bot) {
      return {
        updateId: update.update_id,
        kind: "other",
        chatId: message.chat ? String(message.chat.id) : null,
        personId: message.from ? String(message.from.id) : null,
      };
    }
    return {
      updateId: update.update_id,
      kind: "message",
      chatId: String(message.chat.id),
      chatType: message.chat.type,
      person: {
        id: String(message.from.id),
        username: message.from.username ?? null,
        displayName: displayNameOf(message.from),
      },
      text: message.text ?? "",
    };
  }

  return {
    updateId: update.update_id,
    kind: "other",
    chatId: null,
    personId: null,
  };
}

// ------------------------------------------------------------- helpers ---

type LinkRow = {
  id: string;
  holderId: string;
  telegramChatId: string;
  telegramUserId: string;
  telegramUsername: string | null;
  telegramDisplayName: string | null;
};

function isUniqueError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

async function safeSend(
  config: TelegramConfig,
  chatId: string,
  text: string,
  replyMarkup?: { inline_keyboard: TelegramInlineKeyboard },
): Promise<void> {
  try {
    await sendTelegramMessageWithRetry(config, { chatId, text, replyMarkup });
  } catch (error) {
    console.error(
      `[telegram] outbound message failed: ${error instanceof Error ? error.name : "unknown"}`,
    );
  }
}

async function safeAnswer(
  config: TelegramConfig,
  callbackId: string,
  text: string,
): Promise<void> {
  try {
    await answerTelegramCallback(config, callbackId, text);
  } catch (error) {
    console.error(
      `[telegram] callback answer failed: ${error instanceof Error ? error.name : "unknown"}`,
    );
  }
}

async function findLinkedHolder(
  db: PrismaClient,
  chatId: string,
  userId: string,
): Promise<LinkRow | null> {
  const link = await db.telegramAccountLink.findUnique({
    where: { telegramChatId: chatId },
    select: {
      id: true,
      holderId: true,
      telegramChatId: true,
      telegramUserId: true,
      telegramUsername: true,
      telegramDisplayName: true,
    },
  });
  if (!link) return null;
  // The Telegram user id must match the linked user, not only the chat.
  if (link.telegramUserId !== userId) return null;
  return link;
}

const UNLINKED_TEXT =
  "This Telegram account is not linked to SpareAid. Open SpareAid, sign in as a holder and connect Telegram from the dashboard.";

function linkHelpText(): string {
  return "To link this chat, open SpareAid as a holder, go to the dashboard and generate a Telegram link code. Then send /start with that code here. Never share the code.";
}

// ------------------------------------------------------------- /start ---

async function handleStart(
  db: PrismaClient,
  config: TelegramConfig,
  update: Extract<ParsedTelegramUpdate, { kind: "message" }>,
  payload: string | null,
): Promise<void> {
  if (update.chatType !== "private") {
    return;
  }
  const now = new Date();
  const chatId = update.chatId;
  const userId = update.person.id;

  if (!payload) {
    const existing = await findLinkedHolder(db, chatId, userId);
    await safeSend(
      config,
      chatId,
      existing
        ? "This chat is linked to SpareAid. Physical stock verification requests will arrive here."
        : linkHelpText(),
    );
    return;
  }

  if (!/^[A-Za-z0-9_-]{16,64}$/.test(payload)) {
    await safeSend(
      config,
      chatId,
      "This SpareAid link code is invalid or has expired. Generate a new code in SpareAid.",
    );
    return;
  }

  const tokenHash = hashTelegramLinkToken(payload);
  const token = await db.telegramLinkToken.findUnique({
    where: { tokenHash },
    include: { holder: { select: { id: true, code: true, active: true } } },
  });

  if (!token || token.usedAt || token.expiresAt.getTime() <= now.getTime()) {
    if (token) {
      await db.auditLog
        .create({
          data: {
            action: "telegram.link.rejected",
            entityType: "Holder",
            entityId: token.holderId,
            actorId: null,
            summary: "Expired or already-used Telegram link code was rejected.",
            metadata: {
              reason: token.usedAt ? "token_used" : "token_expired",
              telegramChatId: chatId,
              telegramUserId: userId,
              linkTokenId: token.id,
            },
          },
        })
        .catch(() => undefined);
    }
    await safeSend(
      config,
      chatId,
      "This SpareAid link code is invalid or has expired. Generate a new code in SpareAid.",
    );
    return;
  }

  if (!token.holder.active) {
    await safeSend(
      config,
      chatId,
      "This SpareAid holder is inactive. Contact a SpareAid coordinator.",
    );
    return;
  }

  const conflict = await db.telegramAccountLink.findFirst({
    where: {
      OR: [{ telegramChatId: chatId }, { telegramUserId: userId }],
    },
    select: { holderId: true },
  });
  if (conflict && conflict.holderId !== token.holderId) {
    await db.auditLog
      .create({
        data: {
          action: "telegram.link.rejected",
          entityType: "Holder",
          entityId: token.holderId,
          actorId: null,
          summary: "Telegram account is already linked to another holder.",
          metadata: {
            reason: "telegram_account_in_use",
            telegramChatId: chatId,
            telegramUserId: userId,
            linkTokenId: token.id,
          },
        },
      })
      .catch(() => undefined);
    await safeSend(
      config,
      chatId,
      "This Telegram account is already linked to another SpareAid holder. Each Telegram account can link to one holder only.",
    );
    return;
  }

  let linked = false;
  try {
    await db.$transaction(async (tx) => {
      const claimed = await tx.telegramLinkToken.updateMany({
        where: {
          id: token.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now, usedByChatId: chatId },
      });
      if (claimed.count !== 1) {
        return;
      }

      const link = await tx.telegramAccountLink.upsert({
        where: { holderId: token.holderId },
        create: {
          holderId: token.holderId,
          telegramChatId: chatId,
          telegramUserId: userId,
          telegramUsername: update.person.username,
          telegramDisplayName: update.person.displayName,
          linkedAt: now,
          linkedById: token.createdById,
        },
        update: {
          telegramChatId: chatId,
          telegramUserId: userId,
          telegramUsername: update.person.username,
          telegramDisplayName: update.person.displayName,
          linkedAt: now,
          linkedById: token.createdById,
        },
        select: { id: true },
      });

      await tx.auditLog.create({
        data: {
          action: "telegram.account.linked",
          entityType: "Holder",
          entityId: token.holderId,
          actorId: token.createdById,
          summary: `Telegram account linked to holder ${token.holder.code}.`,
          metadata: {
            telegramAccountLinkId: link.id,
            linkTokenId: token.id,
            holderId: token.holderId,
            holderCode: token.holder.code,
            telegramChatId: chatId,
            telegramUserId: userId,
            telegramUsername: update.person.username,
          },
        },
      });
      linked = true;
    });
  } catch (error) {
    if (isUniqueError(error)) {
      await db.auditLog
        .create({
          data: {
            action: "telegram.link.rejected",
            entityType: "Holder",
            entityId: token.holderId,
            actorId: null,
            summary: "Telegram link conflict: account is already linked.",
            metadata: {
              reason: "telegram_account_in_use",
              telegramChatId: chatId,
              telegramUserId: userId,
              linkTokenId: token.id,
            },
          },
        })
        .catch(() => undefined);
      await safeSend(
        config,
        chatId,
        "This Telegram account is already linked to another SpareAid holder. Each Telegram account can link to one holder only.",
      );
      return;
    }
    throw error;
  }

  if (!linked) {
    await safeSend(
      config,
      chatId,
      "This SpareAid link code is invalid or has expired. Generate a new code in SpareAid.",
    );
    return;
  }

  await safeSend(
    config,
    chatId,
    `Connected to SpareAid holder ${token.holder.code}. Physical stock verification requests will arrive here. A reply is holder-reported stock, not a reservation or a compatibility decision.`,
  );
}

// ---------------------------------------------------------- responses ---

function finalReplyText(row: VerificationRequestWithRelations): string {
  const status = row.status;
  if (status === "CONFIRMED") {
    return `Recorded for ${row.reference}: CONFIRMED available — ${row.confirmedQuantity} pcs · ${row.confirmedCondition ?? "condition not given"} · ${row.confirmedDesignation ?? "designation confirmed"}. Holder-reported via Telegram. Not a reservation and not an interchangeability decision.`;
  }
  if (status === "PARTIALLY_AVAILABLE") {
    return `Recorded for ${row.reference}: PARTIALLY AVAILABLE — ${row.confirmedQuantity} pcs · ${row.confirmedCondition ?? "condition not given"} · ${row.confirmedDesignation ?? "designation confirmed"}. Holder-reported via Telegram. Not a reservation and not an interchangeability decision.`;
  }
  if (status === "UNAVAILABLE") {
    return `Recorded for ${row.reference}: UNAVAILABLE. The confirmed quantity for this stock record was set to zero. Not a reservation.`;
  }
  return `Recorded for ${row.reference}: assistance requested. No stock quantity was changed. A coordinator will follow up.`;
}

async function safeFinalize(
  db: PrismaClient,
  config: TelegramConfig,
  link: LinkRow,
  verificationRequestId: string,
  input: {
    outcome: "CONFIRMED" | "PARTIALLY_AVAILABLE" | "UNAVAILABLE" | "NEEDS_CLARIFICATION";
    confirmedDesignation?: string | null;
    confirmedQuantity?: number | null;
    confirmedCondition?: "NEW" | "USED" | "REFURBISHED" | "DAMAGED" | "UNKNOWN" | null;
    note?: string | null;
    now?: Date;
  },
): Promise<{ ok: true; row: VerificationRequestWithRelations } | { ok: false; message: string }> {
  try {
    const row = await finalizeVerificationResponse(db, {
      verificationRequestId,
      link,
      ...input,
    });
    await safeSend(config, link.telegramChatId, finalReplyText(row));
    return { ok: true, row };
  } catch (error) {
    if (error instanceof VerificationAnswerError) {
      if (error.reason === "EXPIRED") {
        await expireOverdueVerifications(db, { id: verificationRequestId });
      }
      return { ok: false, message: error.message };
    }
    console.error(
      `[telegram] verification response failed: ${error instanceof Error ? error.name : "unknown"}`,
    );
    return { ok: false, message: "The response could not be saved. Try again later." };
  }
}

async function loadRequestWithRelations(
  db: PrismaClient,
  id: string,
): Promise<VerificationRequestWithRelations | null> {
  return db.verificationRequest.findUnique({
    where: { id },
    include: verificationInclude,
  });
}

async function rejectExpiredIfNeeded(
  db: PrismaClient,
  row: { id: string; status: string; expiresAt: Date },
  now: Date,
): Promise<boolean> {
  if (row.status !== "PENDING") return false;
  if (row.expiresAt.getTime() > now.getTime()) return false;
  await expireOverdueVerifications(db, { id: row.id }, now);
  return true;
}

type ParsedCallback =
  | { kind: "action"; action: "c" | "p" | "u" | "h"; id: string }
  | { kind: "condition"; condition: "NEW" | "USED" | "DAMAGED" | "UNKNOWN"; id: string }
  | { kind: "skip_note"; id: string };

export function parseCallbackData(data: string): ParsedCallback | null {
  const idPattern = "[A-Za-z0-9_-]{1,64}";
  let match = new RegExp(`^vr:([cphu]):(${idPattern})$`).exec(data);
  if (match) {
    return {
      kind: "action",
      action: match[1] as "c" | "p" | "u" | "h",
      id: match[2],
    };
  }
  match = new RegExp(`^vc:(new|used|damaged|unknown):(${idPattern})$`).exec(data);
  if (match) {
    return {
      kind: "condition",
      condition: match[1].toUpperCase() as "NEW" | "USED" | "DAMAGED" | "UNKNOWN",
      id: match[2],
    };
  }
  match = new RegExp(`^vn:(${idPattern})$`).exec(data);
  if (match) {
    return { kind: "skip_note", id: match[1] };
  }
  return null;
}

async function sendNotePrompt(
  db: PrismaClient,
  config: TelegramConfig,
  link: LinkRow,
  rowId: string,
  now: Date,
): Promise<void> {
  await safeSend(
    config,
    link.telegramChatId,
    "Step 4 of 4: Send an optional note about the stock, or press Skip note. Keep it under 500 characters.",
    { inline_keyboard: buildSkipNoteKeyboard(rowId) },
  );
}

async function applyCondition(
  db: PrismaClient,
  config: TelegramConfig,
  link: LinkRow,
  verificationRequestId: string,
  condition: "NEW" | "USED" | "DAMAGED" | "UNKNOWN",
  now: Date,
): Promise<"ok" | "stale"> {
  const row = await loadRequestWithRelations(db, verificationRequestId);
  if (!row || row.holderId !== link.holderId) return "stale";
  if (await rejectExpiredIfNeeded(db, row, now)) return "stale";
  if (
    row.status !== "PENDING" ||
    row.conversationStep !== "AWAITING_CONDITION" ||
    row.conversationAction === null ||
    row.draftQuantity === null ||
    row.draftDesignation === null
  ) {
    return "stale";
  }
  const updated = await db.verificationRequest.updateMany({
    where: {
      id: row.id,
      status: "PENDING",
      conversationStep: "AWAITING_CONDITION",
    },
    data: {
      draftCondition: condition,
      conversationStep: "AWAITING_NOTE",
      conversationUpdatedAt: now,
    },
  });
  if (updated.count !== 1) return "stale";
  await sendNotePrompt(db, config, link, row.id, now);
  return "ok";
}

async function finalizeFromDraft(
  db: PrismaClient,
  config: TelegramConfig,
  link: LinkRow,
  row: VerificationRequestWithRelations,
  note: string | null,
  now: Date,
): Promise<void> {
  if (
    !row.inventoryItem ||
    row.inventoryItem.holderId !== link.holderId ||
    row.conversationAction === null ||
    row.draftDesignation === null ||
    row.draftQuantity === null ||
    row.draftCondition === null
  ) {
    await safeSend(
      config,
      link.telegramChatId,
      "This verification draft is incomplete. Start again from the verification message or request assistance.",
    );
    return;
  }

  const action = row.conversationAction === "PARTIAL" ? "PARTIAL" : "CONFIRM";
  const quantityError = validateReportedQuantity(row.draftQuantity, {
    action,
    requestedQuantity: row.requestedQuantity,
    recordedQuantity: row.inventoryItem.recordedQuantity,
    confirmedQuantity: row.inventoryItem.confirmedQuantity,
    reservedQuantity: row.inventoryItem.reservedQuantity,
  });
  if (quantityError) {
    await db.verificationRequest.update({
      where: { id: row.id },
      data: {
        conversationStep: "AWAITING_QUANTITY",
        draftQuantity: null,
        draftCondition: null,
        conversationUpdatedAt: now,
      },
    });
    await safeSend(config, link.telegramChatId, `${quantityError} Enter the quantity again.`);
    return;
  }

  await safeFinalize(db, config, link, row.id, {
    outcome: action === "PARTIAL" ? "PARTIALLY_AVAILABLE" : "CONFIRMED",
    confirmedDesignation: row.draftDesignation,
    confirmedQuantity: row.draftQuantity,
    confirmedCondition: row.draftCondition,
    note,
    now,
  });
}

async function handleCallback(
  db: PrismaClient,
  config: TelegramConfig,
  update: Extract<ParsedTelegramUpdate, { kind: "callback_query" }>,
): Promise<void> {
  if (update.chatType !== "private") {
    await safeAnswer(config, update.callbackId, "Use a private chat with the SpareAid bot.");
    return;
  }
  const link = await findLinkedHolder(db, update.chatId, update.person.id);
  if (!link) {
    await safeAnswer(config, update.callbackId, "This Telegram account is not linked to SpareAid.");
    return;
  }

  const parsed = update.data ? parseCallbackData(update.data) : null;
  if (!parsed) {
    await safeAnswer(config, update.callbackId, "Unsupported action.");
    return;
  }

  const now = new Date();
  const row = await loadRequestWithRelations(db, parsed.id);
  if (!row) {
    await safeAnswer(config, update.callbackId, "Verification request not found.");
    return;
  }
  if (row.holderId !== link.holderId) {
    await db.auditLog
      .create({
        data: {
          action: "telegram.callback.rejected",
          entityType: "VerificationRequest",
          entityId: row.id,
          actorId: null,
          summary: "Telegram callback rejected: linked holder does not own the verification request.",
          metadata: {
            reason: "wrong_holder",
            verificationRequestId: row.id,
            requestId: row.requestId,
            holderId: row.holderId,
            linkedHolderId: link.holderId,
            telegramUserId: link.telegramUserId,
            telegramChatId: link.telegramChatId,
          },
        },
      })
      .catch(() => undefined);
    await safeAnswer(config, update.callbackId, "Not authorized for this request.");
    return;
  }

  if (row.status !== "PENDING") {
    await safeAnswer(config, update.callbackId, "This verification request is already closed.");
    return;
  }
  if (await rejectExpiredIfNeeded(db, row, now)) {
    await safeAnswer(config, update.callbackId, "This verification request has expired.");
    return;
  }

  if (parsed.kind === "action") {
    if (parsed.action === "u") {
      const result = await safeFinalize(db, config, link, row.id, {
        outcome: "UNAVAILABLE",
        now,
      });
      await safeAnswer(
        config,
        update.callbackId,
        result.ok ? "Recorded unavailable." : result.message,
      );
      return;
    }
    if (parsed.action === "h") {
      const result = await safeFinalize(db, config, link, row.id, {
        outcome: "NEEDS_CLARIFICATION",
        note: "Holder requested assistance via Telegram.",
        now,
      });
      await safeAnswer(
        config,
        update.callbackId,
        result.ok ? "Assistance requested." : result.message,
      );
      return;
    }

    if (!row.inventoryItem) {
      await safeAnswer(config, update.callbackId, "This request has no inventory record.");
      return;
    }
    const action = parsed.action === "p" ? "PARTIAL" : "CONFIRM";
    const updated = await db.verificationRequest.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: {
        conversationAction: action,
        conversationStep: "AWAITING_DESIGNATION",
        draftDesignation: null,
        draftQuantity: null,
        draftCondition: null,
        conversationUpdatedAt: now,
      },
    });
    if (updated.count !== 1) {
      await safeAnswer(config, update.callbackId, "This verification request is already closed.");
      return;
    }
    await safeAnswer(
      config,
      update.callbackId,
      action === "PARTIAL"
        ? "Enter the details for partial availability."
        : "Enter the details to confirm availability.",
    );
    await safeSend(
      config,
      link.telegramChatId,
      `Verification ${row.reference}\nStep 1 of 4: Reply with the part designation you see on the part. Expected designation: ${row.inventoryItem.designation}.`,
    );
    return;
  }

  if (parsed.kind === "condition") {
    const result = await applyCondition(
      db,
      config,
      link,
      row.id,
      parsed.condition,
      now,
    );
    await safeAnswer(
      config,
      update.callbackId,
      result === "ok" ? "Condition saved." : "This verification is not waiting for a condition.",
    );
    return;
  }

  // Skip note.
  if (
    row.conversationStep !== "AWAITING_NOTE" ||
    row.conversationAction === null ||
    row.draftDesignation === null ||
    row.draftQuantity === null ||
    row.draftCondition === null
  ) {
    await safeAnswer(config, update.callbackId, "This verification is not waiting for a note.");
    return;
  }
  await safeAnswer(config, update.callbackId, "Note skipped.");
  await finalizeFromDraft(db, config, link, row, null, now);
}

// ------------------------------------------------------ plain messages ---

async function handleMessage(
  db: PrismaClient,
  config: TelegramConfig,
  update: Extract<ParsedTelegramUpdate, { kind: "message" }>,
): Promise<void> {
  if (update.chatType !== "private") {
    return;
  }

  const text = update.text.trim();
  if (!text) {
    await safeSend(config, update.chatId, linkHelpText());
    return;
  }

  if (text.startsWith("/")) {
    const first = text.split(/\s+/, 2);
    const command = first[0].split("@")[0].toLowerCase();
    if (command === "/start") {
      await handleStart(db, config, update, first[1] ?? null);
      return;
    }
  }

  const link = await findLinkedHolder(db, update.chatId, update.person.id);
  if (!link) {
    await safeSend(config, update.chatId, UNLINKED_TEXT);
    return;
  }

  const now = new Date();
  const row = await db.verificationRequest.findFirst({
    where: {
      holderId: link.holderId,
      status: "PENDING",
      conversationStep: { not: "NONE" },
      expiresAt: { gt: now },
    },
    include: verificationInclude,
    orderBy: [{ conversationUpdatedAt: "desc" }, { id: "desc" }],
  });

  if (!row) {
    await safeSend(
      config,
      update.chatId,
      "There is no open verification question for this holder. When a stock check arrives, choose a button and follow the questions.",
    );
    return;
  }

  if (!row.inventoryItem || row.inventoryItem.holderId !== link.holderId) {
    await db.verificationRequest.update({
      where: { id: row.id },
      data: {
        conversationStep: "NONE",
        conversationAction: null,
        conversationUpdatedAt: now,
      },
    });
    await safeSend(config, update.chatId, "This stock record is no longer available. Request assistance instead.");
    return;
  }

  if (row.conversationStep === "AWAITING_DESIGNATION") {
    const designation = text.replace(/\s+/g, " ").slice(0, 120);
    if (
      designation.length < 1 ||
      normalizeDesignation(designation) !== normalizeDesignation(row.inventoryItem.designation)
    ) {
      await safeSend(
        config,
        update.chatId,
        `That designation does not match this stock record (${row.inventoryItem.designation}). Reply with the designation on the part, or choose Need assistance from the original message.`,
      );
      return;
    }
    await db.verificationRequest.update({
      where: { id: row.id, status: "PENDING" },
      data: {
        draftDesignation: designation,
        conversationStep: "AWAITING_QUANTITY",
        conversationUpdatedAt: now,
      },
    });
    const action = row.conversationAction === "PARTIAL" ? "PARTIAL" : "CONFIRM";
    await safeSend(
      config,
      update.chatId,
      action === "PARTIAL"
        ? `Step 2 of 4: Enter the available quantity in pieces. Partial availability must be a whole number less than ${row.requestedQuantity} pcs.`
        : `Step 2 of 4: Enter the available quantity in pieces. Confirm available must be a whole number of at least ${row.requestedQuantity} pcs.`,
    );
    return;
  }

  if (row.conversationStep === "AWAITING_QUANTITY") {
    if (row.conversationAction === null) {
      await safeSend(config, update.chatId, "Start again from the verification message.");
      return;
    }
    if (!/^\d{1,6}$/.test(text)) {
      await safeSend(config, update.chatId, "Enter a whole number of pieces, for example 3.");
      return;
    }
    const quantity = Number(text);
    const action = row.conversationAction === "PARTIAL" ? "PARTIAL" : "CONFIRM";
    const error = validateReportedQuantity(quantity, {
      action,
      requestedQuantity: row.requestedQuantity,
      recordedQuantity: row.inventoryItem.recordedQuantity,
      confirmedQuantity: row.inventoryItem.confirmedQuantity,
      reservedQuantity: row.inventoryItem.reservedQuantity,
    });
    if (error) {
      await safeSend(config, update.chatId, error);
      return;
    }
    await db.verificationRequest.update({
      where: { id: row.id, status: "PENDING" },
      data: {
        draftQuantity: quantity,
        conversationStep: "AWAITING_CONDITION",
        conversationUpdatedAt: now,
      },
    });
    await safeSend(
      config,
      update.chatId,
      "Step 3 of 4: Choose the condition of the part you inspected.",
      { inline_keyboard: buildConditionKeyboard(row.id) },
    );
    return;
  }

  if (row.conversationStep === "AWAITING_CONDITION") {
    const match = /^(new|used|damaged|unknown)$/i.exec(text);
    if (!match) {
      await safeSend(
        config,
        update.chatId,
        "Choose the condition with the buttons: New, Used, Damaged or Unknown, or type one of those words.",
      );
      return;
    }
    const condition = match[1].toUpperCase() as "NEW" | "USED" | "DAMAGED" | "UNKNOWN";
    const result = await applyCondition(db, config, link, row.id, condition, now);
    if (result !== "ok") {
      await safeSend(
        config,
        update.chatId,
        "This verification is no longer waiting for a condition. Start again from the verification message or request assistance.",
      );
    }
    return;
  }

  if (row.conversationStep === "AWAITING_NOTE") {
    const skip = /^\/skip(?:@\w+)?$/i.test(text);
    let note: string | null = null;
    if (!skip) {
      if (text.length > 500) {
        await safeSend(
          config,
          update.chatId,
          "The note is too long. Send 500 characters or fewer, or press Skip note.",
        );
        return;
      }
      note = text;
    }
    await finalizeFromDraft(db, config, link, row, note, now);
  }
}

export async function processTelegramUpdate(
  db: PrismaClient,
  update: ParsedTelegramUpdate,
  config: TelegramConfig,
): Promise<void> {
  if (update.kind === "message") {
    await handleMessage(db, config, update);
    return;
  }
  if (update.kind === "callback_query") {
    await handleCallback(db, config, update);
  }
}

// Re-export helpers used by tests.
export {
  effectiveVerificationStatus,
  formatTelegramIdentity,
  serializeVerificationForEngineer,
};
