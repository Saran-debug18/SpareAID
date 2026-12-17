import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { normalizeDesignation } from "../normalize.ts";
import {
  buildConditionKeyboard,
  buildSkipNoteKeyboard,
  effectiveVerificationStatus,
  finalizeVerificationResponseTx,
  formatTelegramIdentity,
  serializeVerificationForEngineer,
  validateReportedQuantity,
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
        reply_to_message: z
          .object({
            message_id: z.number().int().optional(),
          })
          .passthrough()
          .optional(),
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
      messageId?: string;
      replyToMessageId?: string;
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
      ...(typeof message.message_id === "number"
        ? { messageId: String(message.message_id) }
        : {}),
      ...(typeof message.reply_to_message?.message_id === "number"
        ? { replyToMessageId: String(message.reply_to_message.message_id) }
        : {}),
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

export const DEFAULT_TELEGRAM_PROCESSING_LEASE_MS = 60_000;

type LinkRow = {
  id: string;
  holderId: string;
  telegramChatId: string;
  telegramUserId: string;
  telegramUsername: string | null;
  telegramDisplayName: string | null;
};

type QueuedReply =
  | {
      kind: "message";
      chatId: string;
      text: string;
      replyMarkup?: { inline_keyboard: TelegramInlineKeyboard };
    }
  | {
      kind: "callback";
      callbackId: string;
      text: string;
    };

class TelegramClaimLostError extends Error {
  constructor(message = "Telegram update processing claim was lost.") {
    super(message);
    this.name = "TelegramClaimLostError";
  }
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

async function dispatchReplies(
  config: TelegramConfig,
  replies: QueuedReply[],
): Promise<void> {
  for (const reply of replies) {
    if (reply.kind === "callback") {
      await safeAnswer(config, reply.callbackId, reply.text);
    } else {
      await safeSend(config, reply.chatId, reply.text, reply.replyMarkup);
    }
  }
}

async function findLinkedHolderTx(
  tx: Prisma.TransactionClient,
  chatId: string,
  userId: string,
): Promise<LinkRow | null> {
  const link = await tx.telegramAccountLink.findUnique({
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

async function handleStartTx(
  tx: Prisma.TransactionClient,
  update: Extract<ParsedTelegramUpdate, { kind: "message" }>,
  payload: string | null,
  now: Date,
  replies: QueuedReply[],
): Promise<void> {
  if (update.chatType !== "private") {
    return;
  }
  const chatId = update.chatId;
  const userId = update.person.id;

  if (!payload) {
    const existing = await findLinkedHolderTx(tx, chatId, userId);
    replies.push({
      kind: "message",
      chatId,
      text: existing
        ? "This chat is linked to SpareAid. Physical stock verification requests will arrive here."
        : linkHelpText(),
    });
    return;
  }

  if (!/^[A-Za-z0-9_-]{16,64}$/.test(payload)) {
    replies.push({
      kind: "message",
      chatId,
      text: "This SpareAid link code is invalid or has expired. Generate a new code in SpareAid.",
    });
    return;
  }

  const tokenHash = hashTelegramLinkToken(payload);
  const token = await tx.telegramLinkToken.findUnique({
    where: { tokenHash },
    include: { holder: { select: { id: true, code: true, active: true } } },
  });

  if (!token || token.usedAt || token.expiresAt.getTime() <= now.getTime()) {
    if (token) {
      await tx.auditLog.create({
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
      });
    }
    replies.push({
      kind: "message",
      chatId,
      text: "This SpareAid link code is invalid or has expired. Generate a new code in SpareAid.",
    });
    return;
  }

  if (!token.holder.active) {
    replies.push({
      kind: "message",
      chatId,
      text: "This SpareAid holder is inactive. Contact a SpareAid coordinator.",
    });
    return;
  }

  const conflict = await tx.telegramAccountLink.findFirst({
    where: {
      OR: [{ telegramChatId: chatId }, { telegramUserId: userId }],
    },
    select: { holderId: true },
  });
  if (conflict && conflict.holderId !== token.holderId) {
    await tx.auditLog.create({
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
    });
    replies.push({
      kind: "message",
      chatId,
      text: "This Telegram account is already linked to another SpareAid holder. Each Telegram account can link to one holder only.",
    });
    return;
  }

  const claimed = await tx.telegramLinkToken.updateMany({
    where: {
      id: token.id,
      usedAt: null,
      expiresAt: { gt: now },
    },
    data: { usedAt: now, usedByChatId: chatId },
  });
  if (claimed.count !== 1) {
    replies.push({
      kind: "message",
      chatId,
      text: "This SpareAid link code is invalid or has expired. Generate a new code in SpareAid.",
    });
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

  replies.push({
    kind: "message",
    chatId,
    text: `Connected to SpareAid holder ${token.holder.code}. Physical stock verification requests will arrive here. A reply is holder-reported stock, not a reservation or a compatibility decision.`,
  });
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
  return `Recorded for ${row.reference}: assistance/clarification requested. No stock quantity was changed. Reply here with your question or details and the engineer will see it in SpareAid.`;
}

async function appendTelegramTimelineTx(
  tx: Prisma.TransactionClient,
  params: {
    verificationRequestId: string;
    link: LinkRow;
    senderRole: "HOLDER" | "SYSTEM";
    direction: "INBOUND" | "OUTBOUND" | "INTERNAL";
    content: string;
    externalMessageId?: string | null;
    externalUpdateId?: bigint | null;
    externalReplyToId?: string | null;
    deliveryStatus?: string;
    metadata?: Prisma.InputJsonValue;
    now: Date;
  },
): Promise<void> {
  await tx.verificationMessage.create({
    data: {
      verificationRequestId: params.verificationRequestId,
      senderUserId: null,
      senderLabel:
        params.senderRole === "HOLDER"
          ? formatTelegramIdentity(params.link).slice(0, 160)
          : "SpareAid Telegram Bot",
      senderRole: params.senderRole,
      channel: params.senderRole === "SYSTEM" && params.direction === "INTERNAL" ? "SYSTEM" : "TELEGRAM",
      direction: params.direction,
      content: params.content,
      ...(params.metadata !== undefined ? { metadata: params.metadata } : {}),
      deliveryStatus: params.deliveryStatus ?? "DELIVERED",
      externalMessageId: params.externalMessageId ?? null,
      externalUpdateId: params.externalUpdateId ?? null,
      externalChatId: params.link.telegramChatId,
      externalReplyToId: params.externalReplyToId ?? null,
      createdAt: params.now,
    },
  });

  await tx.verificationRequest.update({
    where: { id: params.verificationRequestId },
    data: {
      lastMessageAt: params.now,
      lastMessageSenderRole: params.senderRole,
      ...(params.senderRole === "HOLDER" ? { holderReadAt: params.now } : {}),
    },
  });
}

async function safeFinalizeTx(
  tx: Prisma.TransactionClient,
  link: LinkRow,
  verificationRequestId: string,
  input: {
    outcome: "CONFIRMED" | "PARTIALLY_AVAILABLE" | "UNAVAILABLE" | "NEEDS_CLARIFICATION";
    confirmedDesignation?: string | null;
    confirmedQuantity?: number | null;
    confirmedCondition?: "NEW" | "USED" | "REFURBISHED" | "DAMAGED" | "UNKNOWN" | null;
    note?: string | null;
    externalUpdateId?: bigint | null;
    now?: Date;
  },
  replies: QueuedReply[],
): Promise<{ ok: true; row: VerificationRequestWithRelations } | { ok: false; message: string }> {
  const outcome = await finalizeVerificationResponseTx(tx, {
    verificationRequestId,
    link,
    ...input,
  });
  if (!outcome.ok) {
    return { ok: false, message: outcome.message };
  }
  const replyText = finalReplyText(outcome.verification);
  replies.push({
    kind: "message",
    chatId: link.telegramChatId,
    text: replyText,
  });
  return { ok: true, row: outcome.verification };
}

async function loadRequestWithRelationsTx(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<VerificationRequestWithRelations | null> {
  return tx.verificationRequest.findUnique({
    where: { id },
    include: verificationInclude,
  });
}

async function rejectExpiredIfNeededTx(
  tx: Prisma.TransactionClient,
  row: {
    id: string;
    reference: string;
    requestId: string;
    holderId: string;
    inventoryItemId: string | null;
    status: string;
    expiresAt: Date;
  },
  now: Date,
): Promise<boolean> {
  if (row.status !== "PENDING") return false;
  if (row.expiresAt.getTime() > now.getTime()) return false;
  const expired = await tx.verificationRequest.updateMany({
    where: { id: row.id, status: "PENDING" },
    data: {
      status: "TIMED_OUT",
      conversationStep: "NONE",
      conversationAction: null,
      conversationUpdatedAt: now,
    },
  });
  if (expired.count === 1) {
      await tx.auditLog.create({
      data: {
        action: "verification.expired",
        entityType: "VerificationRequest",
        entityId: row.id,
        actorId: null,
        summary: `Verification request ${row.reference} expired before a holder answer.`,
        metadata: {
          reference: row.reference,
          requestId: row.requestId,
          holderId: row.holderId,
          inventoryItemId: row.inventoryItemId,
          expiresAt: row.expiresAt.toISOString(),
        },
      },
    });
    await tx.verificationMessage.create({
      data: {
        verificationRequestId: row.id,
        senderUserId: null,
        senderLabel: "SpareAid",
        senderRole: "SYSTEM",
        channel: "SYSTEM",
        direction: "INTERNAL",
        content: `Verification ${row.reference} expired before a holder answer.`,
        deliveryStatus: "EXPIRED",
        createdAt: now,
      },
    });
  }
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

function queueNotePrompt(
  replies: QueuedReply[],
  chatId: string,
  rowId: string,
): void {
  replies.push({
    kind: "message",
    chatId,
    text: "Step 4 of 4: Send an optional note about the stock, or press Skip note. Keep it under 500 characters.",
    replyMarkup: { inline_keyboard: buildSkipNoteKeyboard(rowId) },
  });
}

async function applyConditionTx(
  tx: Prisma.TransactionClient,
  link: LinkRow,
  row: VerificationRequestWithRelations,
  condition: "NEW" | "USED" | "DAMAGED" | "UNKNOWN",
  now: Date,
  replies: QueuedReply[],
): Promise<"ok" | "stale"> {
  if (row.holderId !== link.holderId) return "stale";
  if (await rejectExpiredIfNeededTx(tx, row, now)) return "stale";
  if (
    row.status !== "PENDING" ||
    row.conversationStep !== "AWAITING_CONDITION" ||
    row.conversationAction === null ||
    row.draftQuantity === null ||
    row.draftDesignation === null
  ) {
    return "stale";
  }
  const updated = await tx.verificationRequest.updateMany({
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
  queueNotePrompt(replies, link.telegramChatId, row.id);
  return "ok";
}

async function finalizeFromDraftTx(
  tx: Prisma.TransactionClient,
  link: LinkRow,
  row: VerificationRequestWithRelations,
  note: string | null,
  now: Date,
  replies: QueuedReply[],
  externalUpdateId?: bigint | null,
): Promise<void> {
  if (
    !row.inventoryItem ||
    row.inventoryItem.holderId !== link.holderId ||
    row.conversationAction === null ||
    row.draftDesignation === null ||
    row.draftQuantity === null ||
    row.draftCondition === null
  ) {
    replies.push({
      kind: "message",
      chatId: link.telegramChatId,
      text: "This verification draft is incomplete. Start again from the verification message or request assistance.",
    });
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
    await tx.verificationRequest.update({
      where: { id: row.id },
      data: {
        conversationStep: "AWAITING_QUANTITY",
        draftQuantity: null,
        draftCondition: null,
        conversationUpdatedAt: now,
      },
    });
    replies.push({
      kind: "message",
      chatId: link.telegramChatId,
      text: `${quantityError} Enter the quantity again.`,
    });
    return;
  }

  await safeFinalizeTx(
    tx,
    link,
    row.id,
    {
      outcome: action === "PARTIAL" ? "PARTIALLY_AVAILABLE" : "CONFIRMED",
      confirmedDesignation: row.draftDesignation,
      confirmedQuantity: row.draftQuantity,
      confirmedCondition: row.draftCondition,
      note,
      externalUpdateId,
      now,
    },
    replies,
  );
}

async function handleCallbackTx(
  tx: Prisma.TransactionClient,
  update: Extract<ParsedTelegramUpdate, { kind: "callback_query" }>,
  now: Date,
  replies: QueuedReply[],
): Promise<void> {
  if (update.chatType !== "private") {
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "Use a private chat with the SpareAid bot.",
    });
    return;
  }
  const link = await findLinkedHolderTx(tx, update.chatId, update.person.id);
  if (!link) {
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "This Telegram account is not linked to SpareAid.",
    });
    return;
  }

  const parsed = update.data ? parseCallbackData(update.data) : null;
  if (!parsed) {
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "Unsupported action.",
    });
    return;
  }

  await tx.$queryRaw`
    SELECT "id" FROM "VerificationRequest" WHERE "id" = ${parsed.id} FOR UPDATE
  `;

  const row = await loadRequestWithRelationsTx(tx, parsed.id);
  if (!row) {
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "Verification request not found.",
    });
    return;
  }
  if (row.holderId !== link.holderId) {
    await tx.auditLog.create({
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
    });
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "Not authorized for this request.",
    });
    return;
  }

  if (row.status !== "PENDING") {
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "This verification request is already closed.",
    });
    return;
  }
  if (await rejectExpiredIfNeededTx(tx, row, now)) {
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "This verification request has expired.",
    });
    return;
  }

  if (parsed.kind === "action") {
    const extUpdateId = BigInt(update.updateId);
    if (parsed.action === "u") {
      const result = await safeFinalizeTx(
        tx,
        link,
        row.id,
        { outcome: "UNAVAILABLE", externalUpdateId: extUpdateId, now },
        replies,
      );
      replies.push({
        kind: "callback",
        callbackId: update.callbackId,
        text: result.ok ? "Recorded unavailable." : result.message,
      });
      return;
    }
    if (parsed.action === "h") {
      const result = await safeFinalizeTx(
        tx,
        link,
        row.id,
        {
          outcome: "NEEDS_CLARIFICATION",
          note: "Holder requested assistance via Telegram.",
          externalUpdateId: extUpdateId,
          now,
        },
        replies,
      );
      replies.push({
        kind: "callback",
        callbackId: update.callbackId,
        text: result.ok ? "Assistance requested." : result.message,
      });
      return;
    }

    if (!row.inventoryItem) {
      replies.push({
        kind: "callback",
        callbackId: update.callbackId,
        text: "This request has no inventory record.",
      });
      return;
    }
    const action = parsed.action === "p" ? "PARTIAL" : "CONFIRM";
    const updated = await tx.verificationRequest.updateMany({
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
      replies.push({
        kind: "callback",
        callbackId: update.callbackId,
        text: "This verification request is already closed.",
      });
      return;
    }
    await appendTelegramTimelineTx(tx, {
      verificationRequestId: row.id,
      link,
      senderRole: "HOLDER",
      direction: "INBOUND",
      content: `Started Telegram ${action === "PARTIAL" ? "partial availability" : "availability"} confirmation.`,
      externalUpdateId: extUpdateId,
      now,
    });
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text:
        action === "PARTIAL"
          ? "Enter the details for partial availability."
          : "Enter the details to confirm availability.",
    });
    replies.push({
      kind: "message",
      chatId: link.telegramChatId,
      text: `Verification ${row.reference}\nStep 1 of 4: Reply with the part designation you see on the part. Expected designation: ${row.inventoryItem.designation}.`,
    });
    return;
  }

  if (parsed.kind === "condition") {
    const result = await applyConditionTx(
      tx,
      link,
      row,
      parsed.condition,
      now,
      replies,
    );
    if (result === "ok") {
      await appendTelegramTimelineTx(tx, {
        verificationRequestId: row.id,
        link,
        senderRole: "HOLDER",
        direction: "INBOUND",
        content: `Reported condition via Telegram: ${parsed.condition}.`,
        externalUpdateId: BigInt(update.updateId),
        now,
      });
    }
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text:
        result === "ok"
          ? "Condition saved."
          : "This verification is not waiting for a condition.",
    });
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
    replies.push({
      kind: "callback",
      callbackId: update.callbackId,
      text: "This verification is not waiting for a note.",
    });
    return;
  }
  replies.push({
    kind: "callback",
    callbackId: update.callbackId,
    text: "Note skipped.",
  });
  await finalizeFromDraftTx(tx, link, row, null, now, replies, BigInt(update.updateId));
}

// ------------------------------------------------------ plain messages ---

async function handleMessageTx(
  tx: Prisma.TransactionClient,
  update: Extract<ParsedTelegramUpdate, { kind: "message" }>,
  now: Date,
  replies: QueuedReply[],
): Promise<void> {
  if (update.chatType !== "private") {
    return;
  }

  const text = update.text.trim();
  if (!text) {
    replies.push({
      kind: "message",
      chatId: update.chatId,
      text: linkHelpText(),
    });
    return;
  }

  if (text.startsWith("/")) {
    const first = text.split(/\s+/, 2);
    const command = first[0].split("@")[0].toLowerCase();
    if (command === "/start") {
      await handleStartTx(tx, update, first[1] ?? null, now, replies);
      return;
    }
  }

  const link = await findLinkedHolderTx(tx, update.chatId, update.person.id);
  if (!link) {
    replies.push({
      kind: "message",
      chatId: update.chatId,
      text: UNLINKED_TEXT,
    });
    return;
  }

  const candidate = await tx.verificationRequest.findFirst({
    where: {
      holderId: link.holderId,
      status: "PENDING",
      conversationStep: { not: "NONE" },
      expiresAt: { gt: now },
    },
    select: { id: true },
    orderBy: [{ conversationUpdatedAt: "desc" }, { id: "desc" }],
  });

  if (!candidate) {
    // No active multi-step question is open; accept free-text replies,
    // `/reply V-XXXX ...`, or Telegram `reply_to_message` replies tied to a
    // VerificationRequest owned by this linked holder.
    let targetId: string | null = null;
    let messageBody = text;
    let matchedVia: "reply_command" | "reply_to_message" | "latest_open_thread" | null = null;

    const cmdMatch =
      /^\/reply(?:@\w+)?\s+(V-[A-Z0-9]+)\s+([\s\S]+)$/i.exec(text) ??
      /^(V-[A-Z0-9]+)\s*:\s*([\s\S]+)$/i.exec(text);

    if (cmdMatch) {
      const ref = cmdMatch[1].toUpperCase();
      messageBody = cmdMatch[2].trim();
      const target = await tx.verificationRequest.findUnique({
        where: { reference: ref },
        select: { id: true, holderId: true },
      });
      if (!target || target.holderId !== link.holderId) {
        if (target && target.holderId !== link.holderId) {
          await tx.auditLog.create({
            data: {
              action: "telegram.message.rejected",
              entityType: "VerificationRequest",
              entityId: target.id,
              actorId: null,
              summary: "Telegram message rejected: linked holder does not own the referenced verification.",
              metadata: {
                reason: "wrong_holder",
                verificationRequestId: target.id,
                reference: ref,
                holderId: target.holderId,
                linkedHolderId: link.holderId,
                telegramUserId: link.telegramUserId,
                telegramChatId: link.telegramChatId,
              },
            },
          });
        }
        replies.push({
          kind: "message",
          chatId: update.chatId,
          text: `Verification ${ref} was not found for this holder account.`,
        });
        return;
      }
      targetId = target.id;
      matchedVia = "reply_command";
    } else if (update.replyToMessageId) {
      const repliedMsg = await tx.verificationMessage.findFirst({
        where: {
          externalChatId: update.chatId,
          externalMessageId: update.replyToMessageId,
          verificationRequest: { holderId: link.holderId },
        },
        select: { verificationRequestId: true },
        orderBy: [{ createdAt: "desc" }],
      });
      if (repliedMsg) {
        targetId = repliedMsg.verificationRequestId;
        matchedVia = "reply_to_message";
      } else {
        const repliedVr = await tx.verificationRequest.findFirst({
          where: {
            holderId: link.holderId,
            notificationChatId: update.chatId,
            notificationMessageId: update.replyToMessageId,
          },
          select: { id: true },
        });
        if (repliedVr) {
          targetId = repliedVr.id;
          matchedVia = "reply_to_message";
        }
      }
    }

    if (!targetId) {
      const openThread = await tx.verificationRequest.findFirst({
        where: {
          holderId: link.holderId,
          status: { in: ["PENDING", "NEEDS_CLARIFICATION"] },
        },
        select: { id: true },
        orderBy: [{ lastMessageAt: "desc" }, { requestedAt: "desc" }, { id: "desc" }],
      });
      if (openThread) {
        targetId = openThread.id;
        matchedVia = "latest_open_thread";
      }
    }

    if (!targetId) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "No open verification request is active. Reply directly to a SpareAid check message in Telegram, or send /reply V-XXXX your message.",
      });
      return;
    }

    const cleanBody = messageBody.trim();
    if (!cleanBody) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "Include a message after the verification reference, for example: /reply V-1234 Checking shelf B2 now.",
      });
      return;
    }
    if (cleanBody.length > 1000) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "That reply is too long. Please keep Telegram messages to 1,000 characters or fewer.",
      });
      return;
    }

    await tx.$queryRaw`
      SELECT "id" FROM "VerificationRequest" WHERE "id" = ${targetId} FOR UPDATE
    `;

    const row = await loadRequestWithRelationsTx(tx, targetId);
    if (!row || row.holderId !== link.holderId) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "Verification request not found for this holder.",
      });
      return;
    }
    if (row.status === "CANCELLED") {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: `Verification ${row.reference} was cancelled and can no longer receive replies.`,
      });
      return;
    }

    await appendTelegramTimelineTx(tx, {
      verificationRequestId: row.id,
      link,
      senderRole: "HOLDER",
      direction: "INBOUND",
      content: cleanBody,
      externalMessageId: update.messageId ?? null,
      externalUpdateId: BigInt(update.updateId),
      externalReplyToId: update.replyToMessageId ?? null,
      deliveryStatus: "DELIVERED",
      metadata: {
        via: matchedVia ?? "latest_open_thread",
        replyType: row.status === "NEEDS_CLARIFICATION" ? "clarification" : "message",
      },
      now,
    });

    await tx.auditLog.create({
      data: {
        action: "verification.telegram.message_received",
        entityType: "VerificationRequest",
        entityId: row.id,
        actorId: null,
        summary: `Holder ${row.holder.code} replied on verification ${row.reference} via Telegram.`,
        metadata: {
          verificationRequestId: row.id,
          reference: row.reference,
          requestId: row.requestId,
          holderId: row.holderId,
          via: matchedVia,
          externalUpdateId: String(update.updateId),
          telegramUserId: link.telegramUserId,
          telegramChatId: link.telegramChatId,
        },
      },
    });

    replies.push({
      kind: "message",
      chatId: update.chatId,
      text: `Recorded your message on ${row.reference} (${row.request.reference}). The engineer will see it in SpareAid.`,
    });
    return;
  }

  await tx.$queryRaw`
    SELECT "id" FROM "VerificationRequest" WHERE "id" = ${candidate.id} FOR UPDATE
  `;

  const row = await loadRequestWithRelationsTx(tx, candidate.id);
  if (
    !row ||
    row.holderId !== link.holderId ||
    row.status !== "PENDING" ||
    row.conversationStep === "NONE"
  ) {
    replies.push({
      kind: "message",
      chatId: update.chatId,
      text: "There is no open verification question for this holder. When a stock check arrives, choose a button and follow the questions.",
    });
    return;
  }

  if (await rejectExpiredIfNeededTx(tx, row, now)) {
    replies.push({
      kind: "message",
      chatId: update.chatId,
      text: "This verification request has expired.",
    });
    return;
  }

  if (!row.inventoryItem || row.inventoryItem.holderId !== link.holderId) {
    await tx.verificationRequest.update({
      where: { id: row.id },
      data: {
        conversationStep: "NONE",
        conversationAction: null,
        conversationUpdatedAt: now,
      },
    });
    replies.push({
      kind: "message",
      chatId: update.chatId,
      text: "This stock record is no longer available. Request assistance instead.",
    });
    return;
  }

  if (row.conversationStep === "AWAITING_DESIGNATION") {
    const designation = text.replace(/\s+/g, " ").slice(0, 120);
    if (
      designation.length < 1 ||
      normalizeDesignation(designation) !== normalizeDesignation(row.inventoryItem.designation)
    ) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: `That designation does not match this stock record (${row.inventoryItem.designation}). Reply with the designation on the part, or choose Need assistance from the original message.`,
      });
      return;
    }
    await tx.verificationRequest.update({
      where: { id: row.id, status: "PENDING" },
      data: {
        draftDesignation: designation,
        conversationStep: "AWAITING_QUANTITY",
        conversationUpdatedAt: now,
      },
    });
    await appendTelegramTimelineTx(tx, {
      verificationRequestId: row.id,
      link,
      senderRole: "HOLDER",
      direction: "INBOUND",
      content: `Confirmed part designation via Telegram: ${designation}`,
      externalUpdateId: BigInt(update.updateId),
      now,
    });
    const action = row.conversationAction === "PARTIAL" ? "PARTIAL" : "CONFIRM";
    replies.push({
      kind: "message",
      chatId: update.chatId,
      text:
        action === "PARTIAL"
          ? `Step 2 of 4: Enter the available quantity in pieces. Partial availability must be a whole number less than ${row.requestedQuantity} pcs.`
          : `Step 2 of 4: Enter the available quantity in pieces. Confirm available must be a whole number of at least ${row.requestedQuantity} pcs.`,
    });
    return;
  }

  if (row.conversationStep === "AWAITING_QUANTITY") {
    if (row.conversationAction === null) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "Start again from the verification message.",
      });
      return;
    }
    if (!/^\d{1,6}$/.test(text)) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "Enter a whole number of pieces, for example 3.",
      });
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
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: error,
      });
      return;
    }
    await tx.verificationRequest.update({
      where: { id: row.id, status: "PENDING" },
      data: {
        draftQuantity: quantity,
        conversationStep: "AWAITING_CONDITION",
        conversationUpdatedAt: now,
      },
    });
    await appendTelegramTimelineTx(tx, {
      verificationRequestId: row.id,
      link,
      senderRole: "HOLDER",
      direction: "INBOUND",
      content: `Reported physical quantity via Telegram: ${quantity} pcs`,
      externalUpdateId: BigInt(update.updateId),
      now,
    });
    replies.push({
      kind: "message",
      chatId: update.chatId,
      text: "Step 3 of 4: Choose the condition of the part you inspected.",
      replyMarkup: { inline_keyboard: buildConditionKeyboard(row.id) },
    });
    return;
  }

  if (row.conversationStep === "AWAITING_CONDITION") {
    const match = /^(new|used|damaged|unknown)$/i.exec(text);
    if (!match) {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "Choose the condition with the buttons: New, Used, Damaged or Unknown, or type one of those words.",
      });
      return;
    }
    const condition = match[1].toUpperCase() as "NEW" | "USED" | "DAMAGED" | "UNKNOWN";
    const result = await applyConditionTx(
      tx,
      link,
      row,
      condition,
      now,
      replies,
    );
    if (result === "ok") {
      await appendTelegramTimelineTx(tx, {
        verificationRequestId: row.id,
        link,
        senderRole: "HOLDER",
        direction: "INBOUND",
        content: `Reported condition via Telegram: ${condition}.`,
        externalUpdateId: BigInt(update.updateId),
        now,
      });
    } else {
      replies.push({
        kind: "message",
        chatId: update.chatId,
        text: "This verification is no longer waiting for a condition. Start again from the verification message or request assistance.",
      });
    }
    return;
  }

  if (row.conversationStep === "AWAITING_NOTE") {
    const skip = /^\/skip(?:@\w+)?$/i.test(text);
    let note: string | null = null;
    if (!skip) {
      if (text.length > 500) {
        replies.push({
          kind: "message",
          chatId: update.chatId,
          text: "The note is too long. Send 500 characters or fewer, or press Skip note.",
        });
        return;
      }
      note = text;
    }
    await finalizeFromDraftTx(tx, link, row, note, now, replies, BigInt(update.updateId));
  }
}

export type WebhookDeliveryOptions = {
  now?: Date;
  staleProcessingMs?: number;
  onAfterReceipt?: (recordId: string) => void | Promise<void>;
  onAfterClaim?: (recordId: string, attempt: number) => void | Promise<void>;
  onBeforeTxCommit?: (tx: Prisma.TransactionClient) => void | Promise<void>;
};

export type WebhookDeliveryResult =
  | { kind: "processed"; duplicate: false; attempts: number }
  | { kind: "duplicate"; duplicate: true; status: "PROCESSED" | "IGNORED" }
  | { kind: "in_progress"; duplicate: true; attempts: number }
  | { kind: "rate_limited"; duplicate: false }
  | { kind: "failed"; duplicate: false; attempts: number; errorName: string };

/**
 * Crash-safe, transactionally idempotent Telegram webhook delivery:
 *
 * 1. Persist `RECEIVED` idempotently (with per-chat rate-limit -> `IGNORED`).
 * 2. Acquire row lock (`FOR UPDATE`) on `TelegramUpdate`, returning `duplicate`
 *    for `PROCESSED`/`IGNORED`, `in_progress` for active non-stale `PROCESSING`,
 *    or claiming `RECEIVED`/`FAILED`/stale-`PROCESSING` with incremented `attempts`.
 * 3. Run all business writes + fenced `TelegramUpdate -> PROCESSED` update in a
 *    single database transaction, rolling back cleanly and marking `FAILED` on error.
 * 4. Dispatch outbound Telegram replies only after the transaction commits.
 */
export async function deliverTelegramWebhookUpdate(
  db: PrismaClient,
  parsed: ParsedTelegramUpdate,
  config: TelegramConfig,
  options?: WebhookDeliveryOptions,
): Promise<WebhookDeliveryResult> {
  const now = options?.now ?? new Date();
  const staleProcessingMs =
    options?.staleProcessingMs ?? DEFAULT_TELEGRAM_PROCESSING_LEASE_MS;
  const chatId = parsed.kind === "other" ? parsed.chatId : parsed.chatId || null;
  const telegramUserId =
    parsed.kind === "other" ? parsed.personId : parsed.person.id;

  const receipt = await db.$transaction(
    async (tx) => {
      const candidateId = randomUUID();
      const inserted = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO "TelegramUpdate" (
          "id", "updateId", "kind", "chatId", "telegramUserId",
          "status", "attempts", "receivedAt"
        )
        VALUES (
          ${candidateId},
          ${BigInt(parsed.updateId)},
          ${parsed.kind},
          ${chatId},
          ${telegramUserId},
          'RECEIVED',
          0,
          ${now}
        )
        ON CONFLICT ("updateId") DO NOTHING
        RETURNING "id"
      `;

      if (inserted.length === 1 && chatId) {
        const since = new Date(now.getTime() - 60 * 1000);
        const recent = await tx.telegramUpdate.count({
          where: { chatId, receivedAt: { gte: since } },
        });
        if (recent > config.maxUpdatesPerMinute) {
          await tx.telegramUpdate.update({
            where: { id: inserted[0].id },
            data: {
              status: "IGNORED",
              errorMessage: "Rate limit exceeded.",
              processedAt: now,
            },
          });
          return { rateLimited: true as const, recordId: inserted[0].id };
        }
      }

      return {
        rateLimited: false as const,
        recordId: inserted[0]?.id ?? null,
      };
    },
    { timeout: 15_000, maxWait: 10_000 },
  );

  if (receipt.rateLimited) {
    return { kind: "rate_limited", duplicate: false };
  }

  if (receipt.recordId && options?.onAfterReceipt) {
    await options.onAfterReceipt(receipt.recordId);
  }

  const claim = await db.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          status: string;
          attempts: number;
          processingStartedAt: Date | null;
        }>
      >`
        SELECT "id", "status", "attempts", "processingStartedAt"
        FROM "TelegramUpdate"
        WHERE "updateId" = ${BigInt(parsed.updateId)}
        FOR UPDATE
      `;
      const row = rows[0];
      if (!row) {
        throw new Error("TelegramUpdate missing after receipt.");
      }

      if (row.status === "PROCESSED" || row.status === "IGNORED") {
        return {
          action: "duplicate" as const,
          status: row.status as "PROCESSED" | "IGNORED",
        };
      }

      if (row.status === "PROCESSING") {
        const leaseActive =
          row.processingStartedAt !== null &&
          row.processingStartedAt.getTime() + staleProcessingMs > now.getTime();
        if (leaseActive) {
          return {
            action: "in_progress" as const,
            attempts: row.attempts,
          };
        }
      }

      const nextAttempt = row.attempts + 1;
      await tx.telegramUpdate.update({
        where: { id: row.id },
        data: {
          status: "PROCESSING",
          processingStartedAt: now,
          attempts: nextAttempt,
          errorMessage: null,
        },
      });

      return {
        action: "claimed" as const,
        recordId: row.id,
        attempt: nextAttempt,
      };
    },
    { timeout: 15_000, maxWait: 10_000 },
  );

  if (claim.action === "duplicate") {
    return { kind: "duplicate", duplicate: true, status: claim.status };
  }
  if (claim.action === "in_progress") {
    return {
      kind: "in_progress",
      duplicate: true,
      attempts: claim.attempts,
    };
  }

  if (options?.onAfterClaim) {
    await options.onAfterClaim(claim.recordId, claim.attempt);
  }

  let replies: QueuedReply[] = [];
  try {
    await db.$transaction(
      async (tx) => {
        replies = [];
        if (parsed.kind === "message") {
          await handleMessageTx(tx, parsed, now, replies);
        } else if (parsed.kind === "callback_query") {
          await handleCallbackTx(tx, parsed, now, replies);
        }

        if (options?.onBeforeTxCommit) {
          await options.onBeforeTxCommit(tx);
        }

        const finished = await tx.telegramUpdate.updateMany({
          where: {
            id: claim.recordId,
            status: "PROCESSING",
            attempts: claim.attempt,
          },
          data: {
            status: "PROCESSED",
            processedAt: now,
            errorMessage: null,
          },
        });
        if (finished.count !== 1) {
          throw new TelegramClaimLostError();
        }
      },
      { timeout: 15_000, maxWait: 10_000 },
    );
  } catch (error) {
    if (error instanceof TelegramClaimLostError) {
      return {
        kind: "in_progress",
        duplicate: true,
        attempts: claim.attempt,
      };
    }

    const safeName = error instanceof Error ? error.name : "UnknownError";
    await db.telegramUpdate
      .updateMany({
        where: {
          id: claim.recordId,
          status: "PROCESSING",
          attempts: claim.attempt,
        },
        data: {
          status: "FAILED",
          errorMessage: safeName.slice(0, 80),
        },
      })
      .catch(() => undefined);

    console.error(`[telegram] webhook processing failed: ${safeName}`);
    return {
      kind: "failed",
      duplicate: false,
      attempts: claim.attempt,
      errorName: safeName,
    };
  }

  await dispatchReplies(config, replies);
  return {
    kind: "processed",
    duplicate: false,
    attempts: claim.attempt,
  };
}

export async function processTelegramUpdate(
  db: PrismaClient,
  update: ParsedTelegramUpdate,
  config: TelegramConfig,
): Promise<void> {
  const now = new Date();
  let replies: QueuedReply[] = [];
  await db.$transaction(
    async (tx) => {
      replies = [];
      if (update.kind === "message") {
        await handleMessageTx(tx, update, now, replies);
      } else if (update.kind === "callback_query") {
        await handleCallbackTx(tx, update, now, replies);
      }
    },
    { timeout: 15_000, maxWait: 10_000 },
  );
  await dispatchReplies(config, replies);
}

// Re-export helpers used by tests.
export {
  effectiveVerificationStatus,
  formatTelegramIdentity,
  serializeVerificationForEngineer,
};
