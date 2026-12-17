import type { Prisma, PrismaClient, UserRole } from "@prisma/client";
import type { ApiErrorCode } from "../http.ts";
import { createMatchService } from "../matching-service/service.ts";
import { createPrismaMatchRepository } from "../matching-service/prisma-repository.ts";
import { normalizeDesignation } from "../normalize.ts";
import { createReference } from "../reference.ts";
import {
  expireOverdueReservations,
  expireOverdueReservationsForItemTx,
} from "../reservations/service.ts";
import {
  getTelegramLinkConfig,
  TELEGRAM_DEFAULT_VERIFICATION_TTL_MINUTES,
} from "../telegram/config.ts";
import type { TelegramInlineKeyboard } from "../telegram/client.ts";
import {
  enqueueTelegramOutboxTx,
  flushTelegramOutbox,
  optionalTelegramConfigForOutbox,
} from "../telegram/outbox.ts";

const VERIFICATION_TX_OPTIONS = { maxWait: 15_000, timeout: 15_000 } as const;

/**
 * Verification request service.
 *
 * A verification request is created for an eligible MA-1.2 match and sent to
 * the holder's linked Telegram chat. A Telegram answer never reserves stock and
 * never changes a matching tier. The matching engine remains the only source of
 * compatibility classifications.
 */

export class VerificationServiceError extends Error {
  status: number;
  code: ApiErrorCode;
  details: unknown;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details: unknown = null,
  ) {
    super(message);
    this.name = "VerificationServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const verificationInclude = {
  request: {
    select: {
      id: true,
      reference: true,
      designation: true,
      manufacturer: true,
      quantity: true,
      status: true,
    },
  },
  inventoryItem: {
    select: {
      id: true,
      holderId: true,
      designation: true,
      manufacturer: true,
      condition: true,
      recordedQuantity: true,
      confirmedQuantity: true,
      reservedQuantity: true,
      binLocation: true,
    },
  },
  holder: { select: { id: true, code: true, name: true, active: true } },
  response: true,
  messages: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 100,
  },
} satisfies Prisma.VerificationRequestInclude;

export type VerificationMessageRecord = Prisma.VerificationMessageGetPayload<{}>;

export type VerificationMessageDto = {
  id: string;
  verificationRequestId: string;
  senderUserId: string | null;
  senderLabel: string;
  senderRole: string;
  channel: "IN_APP" | "TELEGRAM" | "SYSTEM";
  direction: "OUTBOUND" | "INBOUND" | "INTERNAL";
  content: string;
  metadata: unknown;
  deliveryStatus: string | null;
  externalMessageId: string | null;
  externalUpdateId: string | null;
  createdAt: string;
};

export function serializeVerificationMessage(
  msg: VerificationMessageRecord,
): VerificationMessageDto {
  return {
    id: msg.id,
    verificationRequestId: msg.verificationRequestId,
    senderUserId: msg.senderUserId,
    senderLabel: msg.senderLabel,
    senderRole: msg.senderRole,
    channel: msg.channel,
    direction: msg.direction,
    content: msg.content,
    metadata: msg.metadata ?? null,
    deliveryStatus: msg.deliveryStatus,
    externalMessageId: msg.externalMessageId,
    externalUpdateId: msg.externalUpdateId ? msg.externalUpdateId.toString() : null,
    createdAt: msg.createdAt.toISOString(),
  };
}

function computeUnreadCount(
  row: VerificationRequestWithRelations,
  viewerRole: "HOLDER" | "ENGINEER" | "OTHER",
): number {
  if (viewerRole === "OTHER") return 0;
  if (viewerRole === "ENGINEER") {
    const readAt = row.engineerReadAt ? row.engineerReadAt.getTime() : row.requestedAt.getTime();
    let count = 0;
    for (const msg of row.messages) {
      const fromOtherParty =
        msg.direction === "INBOUND" ||
        (msg.channel === "SYSTEM" && msg.direction === "INTERNAL");
      if (fromOtherParty && msg.createdAt.getTime() > readAt) {
        count += 1;
      }
    }
    return count;
  }

  const readAt = row.holderReadAt ? row.holderReadAt.getTime() : 0;
  let count = 0;
  for (const msg of row.messages) {
    const fromRequesterSide =
      (msg.direction === "OUTBOUND" && msg.channel === "IN_APP") ||
      (msg.channel === "SYSTEM" && msg.direction === "INTERNAL");
    if (fromRequesterSide && msg.createdAt.getTime() > readAt) {
      count += 1;
    }
  }
  return count;
}

export type VerificationRequestWithRelations = Prisma.VerificationRequestGetPayload<{
  include: typeof verificationInclude;
}>;

export type EffectiveVerificationStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PARTIALLY_AVAILABLE"
  | "UNAVAILABLE"
  | "NEEDS_CLARIFICATION"
  | "REJECTED"
  | "TIMED_OUT"
  | "CANCELLED";

export function effectiveVerificationStatus(
  row: { status: string; expiresAt: Date },
  now: Date = new Date(),
): EffectiveVerificationStatus {
  if (row.status === "PENDING" && row.expiresAt.getTime() <= now.getTime()) {
    return "TIMED_OUT";
  }
  return row.status as EffectiveVerificationStatus;
}

function serializeVerificationBase(
  row: VerificationRequestWithRelations,
  now: Date,
  viewerRole: "HOLDER" | "ENGINEER" | "OTHER",
) {
  const status = effectiveVerificationStatus(row, now);
  return {
    id: row.id,
    reference: row.reference,
    status,
    requestedQuantity: row.requestedQuantity,
    confirmedDesignation: row.confirmedDesignation,
    confirmedQuantity: row.confirmedQuantity,
    confirmedCondition: row.confirmedCondition,
    responseNote: row.responseNote,
    responseSource: row.responseSource,
    requestedAt: row.requestedAt.toISOString(),
    respondedAt: row.respondedAt ? row.respondedAt.toISOString() : null,
    expiresAt: row.expiresAt.toISOString(),
    expired: status === "TIMED_OUT",
    deliveryStatus: row.notificationStatus,
    deliveryAttempts: row.notificationAttempts,
    deliverySentAt: row.notificationSentAt
      ? row.notificationSentAt.toISOString()
      : null,
    lastMessageAt: row.lastMessageAt
      ? row.lastMessageAt.toISOString()
      : row.requestedAt.toISOString(),
    lastMessageSenderRole: row.lastMessageSenderRole ?? null,
    unreadCount: computeUnreadCount(row, viewerRole),
    request: {
      id: row.request.id,
      reference: row.request.reference,
      designation: row.request.designation,
      manufacturer: row.request.manufacturer,
      quantity: row.request.quantity,
    },
    inventoryItem: row.inventoryItem
      ? {
          id: row.inventoryItem.id,
          designation: row.inventoryItem.designation,
          manufacturer: row.inventoryItem.manufacturer,
          condition: row.inventoryItem.condition,
          recordedQuantity: row.inventoryItem.recordedQuantity,
          confirmedQuantity: row.inventoryItem.confirmedQuantity,
          reservedQuantity: row.inventoryItem.reservedQuantity,
        }
      : null,
    response: row.response
      ? {
          id: row.response.id,
          outcome: row.response.outcome,
          confirmedDesignation: row.response.confirmedDesignation,
          confirmedQuantity: row.response.confirmedQuantity,
          confirmedCondition: row.response.confirmedCondition,
          note: row.response.note,
          source: row.response.source,
          respondedAt: row.response.respondedAt.toISOString(),
        }
      : null,
    messages: row.messages.map(serializeVerificationMessage),
  };
}

export function serializeVerificationForHolder(
  row: VerificationRequestWithRelations,
  now: Date = new Date(),
) {
  return serializeVerificationBase(row, now, "HOLDER");
}

export function serializeVerificationForEngineer(
  row: VerificationRequestWithRelations,
  now: Date = new Date(),
  viewerRole: "ENGINEER" | "ADMIN" | "COORDINATOR" = "ENGINEER",
) {
  return {
    ...serializeVerificationBase(row, now, viewerRole === "ENGINEER" ? "ENGINEER" : "OTHER"),
    holder: { id: row.holder.id, code: row.holder.code, name: row.holder.name },
  };
}

/** Mark overdue PENDING requests as TIMED_OUT with one audit row per change. */
export async function expireOverdueVerifications(
  db: PrismaClient,
  filter: { holderId?: string; requestId?: string; id?: string } = {},
  now: Date = new Date(),
): Promise<number> {
  const rows = await db.verificationRequest.findMany({
    where: {
      status: "PENDING",
      expiresAt: { lte: now },
      ...(filter.holderId ? { holderId: filter.holderId } : {}),
      ...(filter.requestId ? { requestId: filter.requestId } : {}),
      ...(filter.id ? { id: filter.id } : {}),
    },
    select: { id: true },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    take: 50,
  });

  if (rows.length === 0) return 0;

  const candidateIds = rows.map((r) => r.id);
  const telegramConfig = optionalTelegramConfigForOutbox();

  const { expiredCount, outboxIds } = await db.$transaction(async (tx) => {
    const transitioned = await tx.$queryRaw<
      {
        id: string;
        reference: string;
        requestId: string;
        holderId: string;
        inventoryItemId: string | null;
        expiresAt: Date;
      }[]
    >`
      UPDATE "VerificationRequest"
      SET
        "status" = 'TIMED_OUT'::"VerificationStatus",
        "conversationStep" = 'NONE'::"TelegramConversationStep",
        "conversationAction" = NULL,
        "conversationUpdatedAt" = ${now},
        "lastMessageAt" = ${now},
        "lastMessageSenderRole" = 'SYSTEM'::"VerificationMessageSenderRole",
        "updatedAt" = ${now}
      WHERE "id" = ANY(${candidateIds})
        AND "status" = 'PENDING'::"VerificationStatus"
        AND "expiresAt" <= ${now}
      RETURNING "id", "reference", "requestId", "holderId", "inventoryItemId", "expiresAt"
    `;

    if (transitioned.length === 0) {
      return { expiredCount: 0, outboxIds: [] as string[] };
    }

    await tx.auditLog.createMany({
      data: transitioned.map((row) => ({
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
          expiresAt: new Date(row.expiresAt).toISOString(),
        } as Prisma.InputJsonValue,
      })),
    });

    await tx.verificationMessage.createMany({
      data: transitioned.map((row) => ({
        verificationRequestId: row.id,
        senderUserId: null,
        senderLabel: "SpareAid",
        senderRole: "SYSTEM",
        channel: "SYSTEM",
        direction: "INTERNAL",
        content: `Verification ${row.reference} expired without a holder answer.`,
        deliveryStatus: "EXPIRED",
        createdAt: now,
      })),
    });

    const queuedIds: string[] = [];
    if (telegramConfig) {
      const holderIds = Array.from(new Set(transitioned.map((r) => r.holderId)));
      const links = await tx.telegramAccountLink.findMany({
        where: { holderId: { in: holderIds } },
        select: { holderId: true, telegramChatId: true },
      });
      const chatByHolder = new Map(links.map((l) => [l.holderId, l.telegramChatId]));
      for (const row of transitioned) {
        const chatId = chatByHolder.get(row.holderId);
        if (!chatId) continue;
        const job = await enqueueTelegramOutboxTx(tx, {
          verificationRequestId: row.id,
          holderId: row.holderId,
          chatId,
          kind: "STATUS_UPDATE",
          idempotencyKey: `vr:expired:${row.id}:${new Date(row.expiresAt).toISOString()}`,
          payload: {
            text: `SpareAid check ${row.reference} has expired without a response.`,
          },
          now,
        });
        queuedIds.push(job.id);
      }
    }

    return { expiredCount: transitioned.length, outboxIds: queuedIds };
  }, VERIFICATION_TX_OPTIONS);

  for (const outboxId of outboxIds) {
    await flushTelegramOutbox(db, {
      outboxId,
      config: telegramConfig,
      immediateAttempts: 1,
      now,
    });
  }
  return expiredCount;
}

// --------------------------------------------------------- messages ---

export function buildVerificationKeyboard(
  verificationRequestId: string,
): TelegramInlineKeyboard {
  return [
    [
      { text: "Confirm available", callback_data: `vr:c:${verificationRequestId}` },
    ],
    [
      {
        text: "Partially available",
        callback_data: `vr:p:${verificationRequestId}`,
      },
      { text: "Unavailable", callback_data: `vr:u:${verificationRequestId}` },
    ],
    [{ text: "Need assistance", callback_data: `vr:h:${verificationRequestId}` }],
  ];
}

export function buildConditionKeyboard(
  verificationRequestId: string,
): TelegramInlineKeyboard {
  return [
    [
      { text: "New", callback_data: `vc:new:${verificationRequestId}` },
      { text: "Used", callback_data: `vc:used:${verificationRequestId}` },
    ],
    [
      { text: "Damaged", callback_data: `vc:damaged:${verificationRequestId}` },
      { text: "Unknown", callback_data: `vc:unknown:${verificationRequestId}` },
    ],
  ];
}

export function buildSkipNoteKeyboard(
  verificationRequestId: string,
): TelegramInlineKeyboard {
  return [
    [{ text: "Skip note", callback_data: `vn:${verificationRequestId}` }],
  ];
}

export function buildVerificationMessage(params: {
  reference: string;
  request: {
    reference: string;
    designation: string;
    manufacturer: string | null;
    quantity: number;
  };
  item: {
    id: string;
    designation: string;
    manufacturer: string;
    condition: string;
    recordedQuantity: number;
    binLocation: string | null;
  };
}): string {
  const manufacturer =
    params.item.manufacturer.trim() ||
    params.request.manufacturer?.trim() ||
    "not recorded";
  const stock = [
    params.item.condition,
    `recorded ${params.item.recordedQuantity} pcs`,
    ...(params.item.binLocation ? [`bin ${params.item.binLocation}`] : []),
  ].join(" · ");

  return [
    `SpareAid physical stock check ${params.reference}`,
    `Part designation: ${params.item.designation}`,
    `Manufacturer: ${manufacturer}`,
    `Requested quantity: ${params.request.quantity} pcs`,
    `Request reference: ${params.request.reference}`,
    `Inventory reference: ${params.item.id}`,
    `Stock on file: ${stock}`,
    "",
    "Please physically inspect the stock and choose an option below. A confirmation asks you to state designation, available quantity and condition. This is a stock check, not a reservation or a compatibility decision.",
  ].join("\n");
}

export function formatTelegramIdentity(link: {
  telegramUsername: string | null;
  telegramDisplayName: string | null;
  telegramUserId: string;
}): string {
  const label = link.telegramUsername
    ? `@${link.telegramUsername}`
    : link.telegramDisplayName?.trim() || `user ${link.telegramUserId}`;
  return `Telegram ${label}`.slice(0, 120);
}

// ------------------------------------------------- quantity rules ---

export type QuantityContext = {
  action: "CONFIRM" | "PARTIAL";
  requestedQuantity: number;
  recordedQuantity: number;
  confirmedQuantity: number;
  reservedQuantity: number;
};

/** Return a holder-facing error message, or null when the quantity is valid. */
export function validateReportedQuantity(
  quantity: number,
  context: QuantityContext,
): string | null {
  if (!Number.isInteger(quantity) || quantity < 0) {
    return "Enter a whole number of pieces.";
  }
  if (quantity > 100_000) {
    return "The quantity is too large. Enter a realistic number of pieces.";
  }
  if (quantity < 1) {
    return "The available quantity must be 1 or more. Choose Unavailable for zero.";
  }
  if (quantity < context.reservedQuantity) {
    return "The quantity cannot be lower than stock already reserved. Contact the coordinator for help.";
  }
  const upper = Math.max(
    context.recordedQuantity,
    context.confirmedQuantity,
    context.requestedQuantity,
    1,
  );
  if (quantity > upper) {
    return `The quantity cannot be higher than ${upper} pcs for this stock record.`;
  }
  if (context.action === "CONFIRM" && quantity < context.requestedQuantity) {
    return `Fewer than ${context.requestedQuantity} pcs are available. Choose Partially available instead.`;
  }
  if (context.action === "PARTIAL" && quantity >= context.requestedQuantity) {
    return `Partially available must be less than the requested ${context.requestedQuantity} pcs. Choose Confirm available or Unavailable.`;
  }
  return null;
}

// --------------------------------------------------- final response ---

export type VerificationTelegramLinkIdentity = {
  id: string;
  holderId: string;
  telegramUserId: string;
  telegramChatId: string;
  telegramUsername: string | null;
  telegramDisplayName: string | null;
};

export type VerificationInAppUserIdentity = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  holderId: string;
};

export type FinalizeResponseInput = {
  verificationRequestId: string;
  link?: VerificationTelegramLinkIdentity;
  responderUser?: VerificationInAppUserIdentity;
  externalUpdateId?: bigint | null;
  outcome: "CONFIRMED" | "PARTIALLY_AVAILABLE" | "UNAVAILABLE" | "NEEDS_CLARIFICATION";
  confirmedDesignation?: string | null;
  confirmedQuantity?: number | null;
  confirmedCondition?: "NEW" | "USED" | "REFURBISHED" | "DAMAGED" | "UNKNOWN" | null;
  note?: string | null;
  now?: Date;
};

export class VerificationAnswerError extends Error {
  reason:
    | "NOT_FOUND"
    | "FORBIDDEN"
    | "EXPIRED"
    | "ALREADY_ANSWERED"
    | "NOT_PENDING"
    | "VALIDATION";

  constructor(
    reason:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "EXPIRED"
      | "ALREADY_ANSWERED"
      | "NOT_PENDING"
      | "VALIDATION",
    message: string,
  ) {
    super(message);
    this.name = "VerificationAnswerError";
    this.reason = reason;
  }
}

export type FinalizeVerificationOutcome =
  | { ok: true; verification: VerificationRequestWithRelations }
  | {
      ok: false;
      reason: VerificationAnswerError["reason"];
      message: string;
    };

function responderSummaryText(params: {
  outcome: FinalizeResponseInput["outcome"];
  confirmedDesignation?: string | null;
  quantity: number | null;
  confirmedCondition?: string | null;
  note?: string | null;
}): string {
  const base =
    params.outcome === "UNAVAILABLE"
      ? "Marked stock as UNAVAILABLE (0 pcs)."
      : params.outcome === "NEEDS_CLARIFICATION"
        ? "Requested clarification from SpareAid / engineer. No stock changed."
        : `${params.outcome === "PARTIALLY_AVAILABLE" ? "Partially confirmed" : "Confirmed"} ${params.quantity} pcs (${params.confirmedDesignation ?? "designation"}, ${params.confirmedCondition ?? "condition"}).`;
  return params.note ? `${base} Note: ${params.note}` : base;
}

/**
 * Execute verification response finalization inside an existing database
 * transaction so either channel (Telegram webhook or in-app Holder UI)
 * shares the exact same locking, stock rules, audit logs and timeline writes.
 */
export async function finalizeVerificationResponseTx(
  tx: Prisma.TransactionClient,
  input: FinalizeResponseInput,
): Promise<FinalizeVerificationOutcome> {
  const now = input.now ?? new Date();
  const isTelegram = Boolean(input.link);
  const responderHolderId = input.link?.holderId ?? input.responderUser?.holderId;
  if (!responderHolderId) {
    return {
      ok: false,
      reason: "FORBIDDEN",
      message: "No linked holder identity was provided for this verification response.",
    };
  }

  await tx.$queryRaw`
    SELECT "id" FROM "VerificationRequest" WHERE "id" = ${input.verificationRequestId} FOR UPDATE
  `;

  const row = await tx.verificationRequest.findUnique({
    where: { id: input.verificationRequestId },
    include: {
      inventoryItem: true,
      request: { select: { reference: true, designation: true } },
      holder: { select: { id: true, code: true, name: true } },
    },
  });
  if (!row) {
    return { ok: false, reason: "NOT_FOUND", message: "Verification request not found." };
  }
  // Holder-level authorization: only the owning holder can respond.
  if (row.holderId !== responderHolderId) {
    return {
      ok: false,
      reason: "FORBIDDEN",
      message: isTelegram
        ? "This Telegram account is not linked to the holder for this request."
        : "You can only respond to verification requests belonging to your own holder.",
    };
  }
  if (row.status !== "PENDING") {
    return {
      ok: false,
      reason:
        row.status === "CONFIRMED" ||
        row.status === "PARTIALLY_AVAILABLE" ||
        row.status === "UNAVAILABLE" ||
        row.status === "NEEDS_CLARIFICATION"
          ? "ALREADY_ANSWERED"
          : "NOT_PENDING",
      message: "This verification request is already closed.",
    };
  }
  if (row.expiresAt.getTime() <= now.getTime()) {
    await tx.verificationRequest.update({
      where: { id: row.id },
      data: {
        status: "TIMED_OUT",
        conversationStep: "NONE",
        conversationAction: null,
        conversationUpdatedAt: now,
        lastMessageAt: now,
        lastMessageSenderRole: "SYSTEM",
      },
    });
    await tx.auditLog.create({
      data: {
        action: "verification.expired",
        entityType: "VerificationRequest",
        entityId: row.id,
        actorId: input.responderUser?.id ?? null,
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
        content: `Verification ${row.reference} expired before a holder response was submitted.`,
        deliveryStatus: "EXPIRED",
        createdAt: now,
      },
    });
    return {
      ok: false,
      reason: "EXPIRED",
      message: "This verification request has expired. No stock was changed.",
    };
  }

  let item = row.inventoryItem;
  if (item) {
    // Serialize against concurrent reservations and expire overdue holds first
    // so confirmation never violates reservedQuantity <= confirmedQuantity.
    await tx.$queryRaw`
      SELECT "id" FROM "InventoryItem" WHERE "id" = ${item.id} FOR UPDATE
    `;
    if (item.reservedQuantity > 0) {
      await expireOverdueReservationsForItemTx(tx, item.id, now);
    }
    item = await tx.inventoryItem.findUnique({ where: { id: item.id } });
  }

  const quantity =
    input.outcome === "UNAVAILABLE"
      ? 0
      : input.outcome === "NEEDS_CLARIFICATION"
        ? null
        : input.confirmedQuantity ?? null;

  if (input.outcome === "CONFIRMED" || input.outcome === "PARTIALLY_AVAILABLE") {
    if (quantity === null || !item) {
      return {
        ok: false,
        reason: "VALIDATION",
        message: "A confirmation needs a stock record and physical quantity.",
      };
    }

    const designation = input.confirmedDesignation?.trim() ?? "";
    if (
      !designation ||
      normalizeDesignation(designation) !== normalizeDesignation(item.designation)
    ) {
      return {
        ok: false,
        reason: "VALIDATION",
        message: `Part designation must match this stock record (${item.designation}). Use Unavailable or Need clarification if the physical part differs.`,
      };
    }

    if (!input.confirmedCondition) {
      return {
        ok: false,
        reason: "VALIDATION",
        message: "Select the inspected condition of the stock.",
      };
    }

    const quantityError = validateReportedQuantity(quantity, {
      action: input.outcome === "PARTIALLY_AVAILABLE" ? "PARTIAL" : "CONFIRM",
      requestedQuantity: row.requestedQuantity,
      recordedQuantity: item.recordedQuantity,
      confirmedQuantity: item.confirmedQuantity,
      reservedQuantity: item.reservedQuantity,
    });
    if (quantityError) {
      return {
        ok: false,
        reason:
          quantity < item.reservedQuantity && !isTelegram
            ? "NOT_PENDING"
            : isTelegram
              ? "NOT_PENDING"
              : "VALIDATION",
        message: quantityError,
      };
    }
  }

  if (input.outcome === "UNAVAILABLE" && item && item.reservedQuantity > 0) {
    return {
      ok: false,
      reason: "NOT_PENDING",
      message: "This stock has active reservations. Contact the coordinator for assistance.",
    };
  }

  const source = isTelegram ? "telegram" : "in_app";
  const channel = isTelegram ? "TELEGRAM" : "IN_APP";
  const verifiedBy = input.link
    ? formatTelegramIdentity(input.link)
    : `${input.responderUser!.name} (${row.holder.code})`.slice(0, 120);
  const responderLabel = input.link
    ? formatTelegramIdentity(input.link)
    : input.responderUser!.name;
  const actorId = input.responderUser?.id ?? null;
  const cleanNote = input.note?.trim() ? input.note.trim() : null;
  const cleanDesignation = input.confirmedDesignation?.trim()
    ? input.confirmedDesignation.trim().replace(/\s+/g, " ").slice(0, 120)
    : null;

  await tx.verificationRequest.update({
    where: { id: row.id },
    data: {
      status: input.outcome,
      confirmedDesignation: cleanDesignation,
      confirmedQuantity: quantity,
      confirmedCondition: input.confirmedCondition ?? null,
      responseNote: cleanNote,
      responseSource: source,
      respondedAt: now,
      conversationStep: "NONE",
      conversationAction: null,
      draftDesignation: null,
      draftQuantity: null,
      draftCondition: null,
      conversationUpdatedAt: now,
      lastMessageAt: now,
      lastMessageSenderRole: "HOLDER",
      holderReadAt: now,
    },
  });

  await tx.verificationResponse.create({
    data: {
      verificationRequestId: row.id,
      holderId: row.holderId,
      inventoryItemId: row.inventoryItemId,
      telegramAccountLinkId: input.link?.id ?? null,
      responderUserId: actorId,
      outcome: input.outcome,
      confirmedDesignation: cleanDesignation,
      confirmedQuantity: quantity,
      confirmedCondition: input.confirmedCondition ?? null,
      note: cleanNote,
      source,
      responderTelegramUserId: input.link?.telegramUserId ?? null,
      responderTelegramChatId: input.link?.telegramChatId ?? null,
      respondedAt: now,
    },
  });

  let inventoryUpdated = false;
  if (item) {
    if (
      input.outcome === "CONFIRMED" ||
      input.outcome === "PARTIALLY_AVAILABLE" ||
      input.outcome === "UNAVAILABLE"
    ) {
      // Holder-confirmed physical shelf check. reservedQuantity stays untouched.
      const verifiedQty =
        input.outcome === "UNAVAILABLE" ? 0 : (quantity ?? 0);
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: {
          confirmedQuantity: verifiedQty,
          physicallyVerifiedQuantity: verifiedQty,
          lastVerifiedAt: now,
          lastVerifiedBy: verifiedBy,
        },
      });
      inventoryUpdated = true;
    }
  }

  await tx.auditLog.create({
    data: {
      action: "verification.responded",
      entityType: "VerificationRequest",
      entityId: row.id,
      actorId,
      summary: `Holder ${row.holder.code} answered verification ${row.reference} (${source}): ${input.outcome}.`,
      metadata: {
        verificationRequestId: row.id,
        reference: row.reference,
        requestId: row.requestId,
        holderId: row.holderId,
        inventoryItemId: row.inventoryItemId,
        telegramAccountLinkId: input.link?.id ?? null,
        telegramUserId: input.link?.telegramUserId ?? null,
        telegramChatId: input.link?.telegramChatId ?? null,
        responderUserId: actorId,
        outcome: input.outcome,
        confirmedDesignation: cleanDesignation,
        confirmedQuantity: quantity,
        confirmedCondition: input.confirmedCondition ?? null,
        note: cleanNote,
        source,
        respondedAt: now.toISOString(),
      },
    },
  });

  if (inventoryUpdated && item) {
    await tx.auditLog.create({
      data: {
        action: isTelegram ? "inventory.telegram.verified" : "inventory.verified",
        entityType: "InventoryItem",
        entityId: item.id,
        actorId,
        summary: `Holder ${row.holder.code} verified stock for ${item.designation} (${source}).`,
        metadata: {
          inventoryItemId: item.id,
          verificationRequestId: row.id,
          reference: row.reference,
          requestId: row.requestId,
          holderId: row.holderId,
          telegramAccountLinkId: input.link?.id ?? null,
          responderUserId: actorId,
          outcome: input.outcome,
          confirmedQuantity: quantity,
          confirmedCondition: input.confirmedCondition ?? null,
          lastVerifiedAt: now.toISOString(),
          lastVerifiedBy: verifiedBy,
          reservedQuantity: item.reservedQuantity,
          source,
          note: "Holder-verified stock. Not genuine-product verification, not interchangeability and not a reservation.",
        },
      },
    });
  }

  await tx.verificationMessage.create({
    data: {
      verificationRequestId: row.id,
      senderUserId: actorId,
      senderLabel: responderLabel.slice(0, 160),
      senderRole: "HOLDER",
      channel,
      direction: "INBOUND",
      content: responderSummaryText({
        outcome: input.outcome,
        confirmedDesignation: cleanDesignation,
        quantity,
        confirmedCondition: input.confirmedCondition,
        note: cleanNote,
      }),
      metadata: {
        outcome: input.outcome,
        confirmedDesignation: cleanDesignation,
        confirmedQuantity: quantity,
        confirmedCondition: input.confirmedCondition ?? null,
        source,
      },
      deliveryStatus: "RECORDED",
      externalUpdateId: input.externalUpdateId ?? null,
      externalChatId: input.link?.telegramChatId ?? null,
      createdAt: now,
    },
  });

  if (!isTelegram && optionalTelegramConfigForOutbox()) {
    const link = await tx.telegramAccountLink.findUnique({
      where: { holderId: row.holderId },
      select: { telegramChatId: true },
    });
    if (link) {
      await enqueueTelegramOutboxTx(tx, {
        verificationRequestId: row.id,
        holderId: row.holderId,
        chatId: link.telegramChatId,
        kind: "STATUS_UPDATE",
        idempotencyKey: `vr:inapp-answer:${row.id}`,
        payload: {
          text: [
            `SpareAid stock check ${row.reference} (${row.request.reference}) updated via web app: ${input.outcome}.`,
            ...(cleanDesignation ? [`Designation: ${cleanDesignation}`] : []),
            ...(quantity !== null ? [`Quantity: ${quantity} pcs`] : []),
            ...(input.confirmedCondition ? [`Condition: ${input.confirmedCondition}`] : []),
            ...(cleanNote ? [`Note: ${cleanNote}`] : []),
          ].join("\n"),
        },
        now,
      });
    }
  }

  const updated = await tx.verificationRequest.findUniqueOrThrow({
    where: { id: row.id },
    include: verificationInclude,
  });

  return { ok: true, verification: updated };
}

export async function finalizeVerificationResponse(
  db: PrismaClient,
  input: FinalizeResponseInput,
): Promise<VerificationRequestWithRelations> {
  try {
    const outcome = await db.$transaction(
      (tx) => finalizeVerificationResponseTx(tx, input),
      VERIFICATION_TX_OPTIONS,
    );
    if (!outcome.ok) {
      throw new VerificationAnswerError(outcome.reason, outcome.message);
    }
    return outcome.verification;
  } catch (error) {
    if (error instanceof VerificationAnswerError) throw error;
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      throw new VerificationAnswerError(
        "ALREADY_ANSWERED",
        "This verification request already has an answer.",
      );
    }
    throw error;
  }
}

export async function submitInAppVerificationResponse(
  db: PrismaClient,
  params: {
    verificationRequestId: string;
    responderUser: VerificationInAppUserIdentity;
    outcome: FinalizeResponseInput["outcome"];
    confirmedDesignation?: string | null;
    confirmedQuantity?: number | null;
    confirmedCondition?: FinalizeResponseInput["confirmedCondition"];
    note?: string | null;
    now?: Date;
  },
) {
  try {
    const now = params.now ?? new Date();
    const row = await finalizeVerificationResponse(db, {
      verificationRequestId: params.verificationRequestId,
      responderUser: params.responderUser,
      outcome: params.outcome,
      confirmedDesignation: params.confirmedDesignation,
      confirmedQuantity: params.confirmedQuantity,
      confirmedCondition: params.confirmedCondition,
      note: params.note,
      now,
    });
    const telegramConfig = optionalTelegramConfigForOutbox();
    if (telegramConfig) {
      await flushTelegramOutbox(db, {
        verificationRequestId: row.id,
        config: telegramConfig,
        immediateAttempts: 1,
        now,
      });
    }
    return serializeVerificationForHolder(row, now);
  } catch (error) {
    if (error instanceof VerificationAnswerError) {
      const status =
        error.reason === "NOT_FOUND"
          ? 404
          : error.reason === "FORBIDDEN"
            ? 403
            : error.reason === "VALIDATION"
              ? 422
              : 409;
      const code =
        error.reason === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.reason === "FORBIDDEN"
            ? "FORBIDDEN"
            : error.reason === "VALIDATION"
              ? "VALIDATION_ERROR"
              : "CONFLICT";
      throw new VerificationServiceError(status, code, error.message);
    }
    throw error;
  }
}

const DEFAULT_MESSAGE_MAX_PER_MINUTE = 20;

function messageRateLimitMax(): number {
  const raw = Number(
    process.env.VERIFICATION_MESSAGE_MAX_PER_MINUTE ?? DEFAULT_MESSAGE_MAX_PER_MINUTE,
  );
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_MESSAGE_MAX_PER_MINUTE;
  return Math.min(200, Math.floor(raw));
}

export function buildOutboundTelegramNote(params: {
  reference: string;
  requestReference: string;
  designation: string;
  senderName: string;
  senderRole: UserRole;
  content: string;
}): string {
  const roleTitle =
    params.senderRole === "ADMIN"
      ? "Admin"
      : params.senderRole === "COORDINATOR"
        ? "Coordinator"
        : "Engineer";
  return [
    `SpareAid update on check ${params.reference} (${params.requestReference})`,
    `Part: ${params.designation}`,
    `From: ${params.senderName} (${roleTitle})`,
    "",
    params.content,
    "",
    `Reply directly to this message in Telegram (or start with /reply ${params.reference} ...) to respond.`,
  ].join("\n");
}

/**
 * Append a message tied strictly to an existing VerificationRequest.
 * Plain messages never alter stock quantities or verification outcomes.
 * When sent by an engineer/coordinator/admin for a holder with linked Telegram,
 * an outbound delivery job is enqueued in the same transaction and flushed
 * post-commit via the transactional outbox without ever rolling back the note.
 */
export async function postVerificationMessage(
  db: PrismaClient,
  params: {
    verificationRequestId: string;
    user: {
      id: string;
      name: string;
      role: UserRole;
      holderId: string | null;
    };
    content: string;
    now?: Date;
  },
): Promise<VerificationMessageDto> {
  const now = params.now ?? new Date();
  const cleanContent = params.content.trim();
  if (!cleanContent) {
    throw new VerificationServiceError(
      422,
      "VALIDATION_ERROR",
      "Message content cannot be empty.",
    );
  }

  const maxPerMinute = messageRateLimitMax();
  const windowStart = new Date(now.getTime() - 60_000);
  const recentCount = await db.verificationMessage.count({
    where: {
      senderUserId: params.user.id,
      createdAt: { gte: windowStart },
    },
  });
  if (recentCount >= maxPerMinute) {
    throw new VerificationServiceError(
      429,
      "RATE_LIMITED",
      "Too many messages sent in a short window. Wait a moment before sending another message.",
    );
  }

  const telegramConfig = optionalTelegramConfigForOutbox();

  const { message, outboxId } = await db.$transaction(async (tx) => {
    const vr = await tx.verificationRequest.findUnique({
      where: { id: params.verificationRequestId },
      select: {
        id: true,
        reference: true,
        status: true,
        holderId: true,
        requestId: true,
        request: { select: { reference: true, requesterId: true, designation: true } },
        inventoryItem: { select: { designation: true } },
      },
    });
    if (!vr) {
      throw new VerificationServiceError(
        404,
        "NOT_FOUND",
        "Verification request not found.",
      );
    }

    if (params.user.role === "HOLDER") {
      if (!params.user.holderId || vr.holderId !== params.user.holderId) {
        throw new VerificationServiceError(
          403,
          "FORBIDDEN",
          "You can only comment on verification requests belonging to your own holder.",
        );
      }
    } else if (params.user.role === "ENGINEER") {
      if (vr.request.requesterId !== params.user.id) {
        throw new VerificationServiceError(
          403,
          "FORBIDDEN",
          "You can only comment on verification requests for your own spare requests.",
        );
      }
    } else if (params.user.role !== "ADMIN" && params.user.role !== "COORDINATOR") {
      throw new VerificationServiceError(
        403,
        "FORBIDDEN",
        "Your role cannot post verification messages.",
      );
    }

    const isHolder = params.user.role === "HOLDER";
    const link =
      !isHolder && telegramConfig
        ? await tx.telegramAccountLink.findUnique({
            where: { holderId: vr.holderId },
            select: { telegramChatId: true },
          })
        : null;
    const willQueueTelegram = Boolean(link && telegramConfig);

    const msg = await tx.verificationMessage.create({
      data: {
        verificationRequestId: vr.id,
        senderUserId: params.user.id,
        senderLabel: params.user.name.slice(0, 160),
        senderRole: params.user.role,
        channel: "IN_APP",
        direction: isHolder ? "INBOUND" : "OUTBOUND",
        content: cleanContent,
        deliveryStatus: willQueueTelegram ? "SENT" : "IN_APP_ONLY",
        externalChatId: link?.telegramChatId ?? null,
        createdAt: now,
      },
    });

    await tx.verificationRequest.update({
      where: { id: vr.id },
      data: {
        lastMessageAt: now,
        lastMessageSenderRole: params.user.role,
        ...(isHolder ? { holderReadAt: now } : {}),
        ...(params.user.role === "ENGINEER" ? { engineerReadAt: now } : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        action: "verification.message.posted",
        entityType: "VerificationRequest",
        entityId: vr.id,
        actorId: params.user.id,
        summary: `${params.user.name} posted an in-app note on verification ${vr.reference}.`,
        metadata: {
          verificationRequestId: vr.id,
          reference: vr.reference,
          messageId: msg.id,
          channel: "IN_APP",
          senderRole: params.user.role,
          telegramQueued: willQueueTelegram,
        },
      },
    });

    let createdOutboxId: string | null = null;
    if (link && telegramConfig) {
      const designation = vr.inventoryItem?.designation ?? vr.request.designation;
      const text = buildOutboundTelegramNote({
        reference: vr.reference,
        requestReference: vr.request.reference,
        designation,
        senderName: params.user.name,
        senderRole: params.user.role,
        content: cleanContent,
      });
      const outbox = await enqueueTelegramOutboxTx(tx, {
        verificationRequestId: vr.id,
        verificationMessageId: msg.id,
        holderId: vr.holderId,
        chatId: link.telegramChatId,
        kind: "OUTBOUND_MESSAGE",
        idempotencyKey: `msg:${msg.id}`,
        payload: {
          text,
          ...(vr.status === "PENDING"
            ? { replyMarkup: { inline_keyboard: buildVerificationKeyboard(vr.id) } }
            : {}),
        },
        now,
      });
      createdOutboxId = outbox.id;
    }

    return { message: msg, outboxId: createdOutboxId };
  }, VERIFICATION_TX_OPTIONS);

  if (outboxId && telegramConfig) {
    await flushTelegramOutbox(db, {
      outboxId,
      config: telegramConfig,
      immediateAttempts: Math.min(2, telegramConfig.maxSendAttempts),
      now,
    });
    const refreshed = await db.verificationMessage.findUnique({
      where: { id: message.id },
    });
    if (refreshed) return serializeVerificationMessage(refreshed);
  }

  return serializeVerificationMessage(message);
}

/** Mark one verification thread as read for the signed-in ENGINEER or HOLDER. */
export async function markVerificationRead(
  db: PrismaClient,
  params: {
    verificationRequestId: string;
    user: {
      id: string;
      role: UserRole;
      holderId: string | null;
    };
    now?: Date;
  },
) {
  const now = params.now ?? new Date();
  const vr = await db.verificationRequest.findUnique({
    where: { id: params.verificationRequestId },
    select: {
      id: true,
      holderId: true,
      request: { select: { requesterId: true } },
    },
  });
  if (!vr) {
    throw new VerificationServiceError(
      404,
      "NOT_FOUND",
      "Verification request not found.",
    );
  }

  if (params.user.role === "HOLDER") {
    if (!params.user.holderId || vr.holderId !== params.user.holderId) {
      throw new VerificationServiceError(
        403,
        "FORBIDDEN",
        "You can only mark verification requests belonging to your own holder.",
      );
    }
    await db.verificationRequest.update({
      where: { id: vr.id },
      data: { holderReadAt: now },
    });
  } else if (params.user.role === "ENGINEER") {
    if (vr.request.requesterId !== params.user.id) {
      throw new VerificationServiceError(
        403,
        "FORBIDDEN",
        "You can only mark verification requests for your own spare requests.",
      );
    }
    await db.verificationRequest.update({
      where: { id: vr.id },
      data: { engineerReadAt: now },
    });
  } else if (params.user.role !== "ADMIN" && params.user.role !== "COORDINATOR") {
    throw new VerificationServiceError(403, "FORBIDDEN", "Not authorized.");
  }

  return { id: vr.id, readAt: now.toISOString(), unreadCount: 0 };
}

/** Count unread verification messages across the user's scoped verification queue. */
export async function countUnreadVerifications(
  db: PrismaClient,
  user: { id: string; role: UserRole; holderId: string | null },
): Promise<{ unreadMessages: number; unreadThreads: number }> {
  if (user.role === "HOLDER") {
    if (!user.holderId) return { unreadMessages: 0, unreadThreads: 0 };
    const rows = await db.$queryRaw<{ msg_count: number; thread_count: number }[]>`
      SELECT
        COUNT(m."id")::int AS msg_count,
        COUNT(DISTINCT vr."id")::int AS thread_count
      FROM "VerificationRequest" vr
      JOIN "VerificationMessage" m ON m."verificationRequestId" = vr."id"
      WHERE vr."holderId" = ${user.holderId}
        AND (
          (m."direction" = 'OUTBOUND'::"VerificationMessageDirection" AND m."channel" = 'IN_APP'::"VerificationChannel")
          OR (m."channel" = 'SYSTEM'::"VerificationChannel" AND m."direction" = 'INTERNAL'::"VerificationMessageDirection")
        )
        AND (vr."holderReadAt" IS NULL OR m."createdAt" > vr."holderReadAt")
    `;
    const first = rows[0];
    return {
      unreadMessages: Number(first?.msg_count ?? 0),
      unreadThreads: Number(first?.thread_count ?? 0),
    };
  }

  if (user.role === "ENGINEER") {
    const rows = await db.$queryRaw<{ msg_count: number; thread_count: number }[]>`
      SELECT
        COUNT(m."id")::int AS msg_count,
        COUNT(DISTINCT vr."id")::int AS thread_count
      FROM "VerificationRequest" vr
      JOIN "SpareRequest" sr ON sr."id" = vr."requestId"
      JOIN "VerificationMessage" m ON m."verificationRequestId" = vr."id"
      WHERE sr."requesterId" = ${user.id}
        AND (
          m."direction" = 'INBOUND'::"VerificationMessageDirection"
          OR (m."channel" = 'SYSTEM'::"VerificationChannel" AND m."direction" = 'INTERNAL'::"VerificationMessageDirection")
        )
        AND m."createdAt" > COALESCE(vr."engineerReadAt", vr."requestedAt")
    `;
    const first = rows[0];
    return {
      unreadMessages: Number(first?.msg_count ?? 0),
      unreadThreads: Number(first?.thread_count ?? 0),
    };
  }

  return { unreadMessages: 0, unreadThreads: 0 };
}

// ------------------------------------------------- request creation ---

type Actor = { id: string; name: string; role?: UserRole };

export type CreateVerificationResult = {
  verification: ReturnType<typeof serializeVerificationForEngineer>;
  reused: boolean;
  sent: boolean;
  channel: "in_app" | "telegram";
  notificationWarning?: string;
};

function verificationTtlMinutes(): number {
  try {
    return getTelegramLinkConfig().verificationTtlMinutes;
  } catch {
    return TELEGRAM_DEFAULT_VERIFICATION_TTL_MINUTES;
  }
}

export async function createVerificationRequest(
  db: PrismaClient,
  params: { requestId: string; inventoryItemId: string; actor: Actor },
): Promise<CreateVerificationResult> {
  const now = new Date();
  const ttlMinutes = verificationTtlMinutes();
  const telegramConfig = optionalTelegramConfigForOutbox();

  const request = await db.spareRequest.findUnique({
    where: { id: params.requestId },
    select: {
      id: true,
      reference: true,
      designation: true,
      manufacturer: true,
      quantity: true,
      status: true,
    },
  });
  if (!request) {
    throw new VerificationServiceError(404, "NOT_FOUND", "No spare request exists with this id.");
  }

  let matches;
  try {
    await expireOverdueReservations(db, { inventoryItemId: params.inventoryItemId }, now);
    const service = createMatchService(createPrismaMatchRepository(db));
    matches = await service.getMatches(params.requestId);
  } catch (error) {
    if (error instanceof Error && error.name === "MatchServiceInputError") {
      throw new VerificationServiceError(422, "VALIDATION_ERROR", error.message);
    }
    throw error;
  }

  const candidate = matches.tiers.matches.find(
    (entry) => entry.inventoryItemId === params.inventoryItemId,
  );
  if (!candidate) {
    throw new VerificationServiceError(
      409,
      "CONFLICT",
      "Only an eligible ranked match can receive a physical stock check. T4, rejected and unacknowledged T3 candidates are not eligible.",
    );
  }

  const item = await db.inventoryItem.findUnique({
    where: { id: params.inventoryItemId },
    select: {
      id: true,
      holderId: true,
      designation: true,
      manufacturer: true,
      condition: true,
      recordedQuantity: true,
      confirmedQuantity: true,
      reservedQuantity: true,
      binLocation: true,
      holder: { select: { id: true, code: true, name: true, active: true } },
    },
  });
  if (!item) {
    throw new VerificationServiceError(404, "NOT_FOUND", "The inventory record was not found.");
  }
  if (item.holderId !== candidate.holder.id) {
    throw new VerificationServiceError(403, "FORBIDDEN", "The holder does not match the candidate.");
  }
  if (!item.holder.active) {
    throw new VerificationServiceError(
      409,
      "CONFLICT",
      "The holder is inactive and cannot receive a verification request.",
    );
  }

  const link = await db.telegramAccountLink.findUnique({
    where: { holderId: item.holderId },
  });

  await expireOverdueVerifications(
    db,
    { requestId: request.id, holderId: item.holderId },
    now,
  );

  const include = verificationInclude;
  const existing = await db.verificationRequest.findUnique({
    where: { requestId_holderId: { requestId: request.id, holderId: item.holderId } },
    include,
  });

  const canSendTelegram = Boolean(link && telegramConfig);
  const actorRole =
    params.actor.role === "ADMIN" ||
    params.actor.role === "COORDINATOR" ||
    params.actor.role === "HOLDER"
      ? params.actor.role
      : "ENGINEER";

  let row: VerificationRequestWithRelations;
  let createdNew = false;
  let queuedOutboxId: string | null = null;
  const telegramMsgAt = new Date(now.getTime() + 1);

  if (existing) {
    if (existing.status === "PENDING") {
      if (existing.inventoryItemId !== item.id) {
        throw new VerificationServiceError(
          409,
          "CONFLICT",
          "An active verification request already exists for this holder on this request.",
          { verificationId: existing.id, reference: existing.reference },
        );
      }
      if (!canSendTelegram || existing.notificationStatus === "SENT") {
        // Reuse existing active check cleanly without failing or double-sending.
        return {
          verification: serializeVerificationForEngineer(existing, now),
          reused: true,
          sent: false,
          channel: existing.notificationStatus === "SENT" ? "telegram" : "in_app",
        };
      }
      const idempotencyKey = `vr:${existing.id}:${existing.reference}`;
      const existingOutbox = await db.telegramOutbox.findUnique({
        where: { idempotencyKey },
        select: { id: true },
      });
      if (existingOutbox) {
        queuedOutboxId = existingOutbox.id;
        row = existing;
      } else {
        const text = buildVerificationMessage({ reference: existing.reference, request, item });
        const keyboard = buildVerificationKeyboard(existing.id);
        const queued = await db.$transaction(async (tx) => {
          const tgMsg = await tx.verificationMessage.create({
            data: {
              verificationRequestId: existing.id,
              senderUserId: null,
              senderLabel: "SpareAid Telegram Bot",
              senderRole: "SYSTEM",
              channel: "TELEGRAM",
              direction: "OUTBOUND",
              content: text,
              deliveryStatus: "SENT",
              externalChatId: link!.telegramChatId,
              createdAt: now,
            },
          });
          const job = await enqueueTelegramOutboxTx(tx, {
            verificationRequestId: existing.id,
            verificationMessageId: tgMsg.id,
            holderId: item.holderId,
            chatId: link!.telegramChatId,
            kind: "VERIFICATION_REQUEST",
            idempotencyKey,
            payload: { text, replyMarkup: { inline_keyboard: keyboard } },
            now,
          });
          const latest = await tx.verificationRequest.findUniqueOrThrow({
            where: { id: existing.id },
            include,
          });
          return { latest, outboxId: job.id };
        }, VERIFICATION_TX_OPTIONS);
        row = queued.latest;
        queuedOutboxId = queued.outboxId;
      }
    } else if (existing.status === "TIMED_OUT" || existing.status === "CANCELLED") {
      const nextReference = createReference("V");
      const text = buildVerificationMessage({ reference: nextReference, request, item });
      const keyboard = buildVerificationKeyboard(existing.id);

      const renewed = await db.$transaction(async (tx) => {
        const reset = await tx.verificationRequest.update({
          where: { id: existing.id },
          data: {
            reference: nextReference,
            inventoryItemId: item.id,
            status: "PENDING",
            requestedQuantity: request.quantity,
            requestedAt: now,
            expiresAt: new Date(now.getTime() + ttlMinutes * 60 * 1000),
            confirmedDesignation: null,
            confirmedQuantity: null,
            confirmedCondition: null,
            responseNote: null,
            responseSource: null,
            respondedAt: null,
            notificationStatus: "NOT_SENT",
            notificationAttempts: 0,
            notificationMessageId: null,
            notificationChatId: link?.telegramChatId ?? null,
            notificationSentAt: null,
            notificationError: null,
            conversationStep: "NONE",
            conversationAction: null,
            draftDesignation: null,
            draftQuantity: null,
            draftCondition: null,
            conversationUpdatedAt: null,
            engineerReadAt: actorRole === "ENGINEER" ? telegramMsgAt : null,
            holderReadAt: null,
            lastMessageAt: canSendTelegram ? telegramMsgAt : now,
            lastMessageSenderRole: actorRole,
          },
          include,
        });
        await tx.auditLog.create({
          data: {
            action: "verification.requested",
            entityType: "VerificationRequest",
            entityId: reset.id,
            actorId: params.actor.id,
            summary: `Verification ${reset.reference} renewed for request ${request.reference} and holder ${item.holder.code}.`,
            metadata: {
              reference: reset.reference,
              requestId: request.id,
              requestReference: request.reference,
              holderId: item.holderId,
              holderCode: item.holder.code,
              inventoryItemId: item.id,
              requestedQuantity: request.quantity,
              expiresAt: reset.expiresAt.toISOString(),
              renewedFromStatus: existing.status,
              actor: params.actor.name,
            },
          },
        });
        await tx.verificationMessage.create({
          data: {
            verificationRequestId: reset.id,
            senderUserId: params.actor.id,
            senderLabel: params.actor.name.slice(0, 160),
            senderRole: actorRole,
            channel: "IN_APP",
            direction: "OUTBOUND",
            content: `Physical stock verification ${reset.reference} requested for ${item.designation} (${request.quantity} pcs).`,
            deliveryStatus: canSendTelegram ? "SENT" : "IN_APP_ONLY",
            metadata: {
              reference: reset.reference,
              requestReference: request.reference,
              designation: item.designation,
              requestedQuantity: request.quantity,
              renewedFromStatus: existing.status,
            },
            createdAt: now,
          },
        });

        let outboxId: string | null = null;
        if (canSendTelegram && link) {
          const tgMsg = await tx.verificationMessage.create({
            data: {
              verificationRequestId: reset.id,
              senderUserId: null,
              senderLabel: "SpareAid Telegram Bot",
              senderRole: "SYSTEM",
              channel: "TELEGRAM",
              direction: "OUTBOUND",
              content: text,
              deliveryStatus: "SENT",
              externalChatId: link.telegramChatId,
              createdAt: telegramMsgAt,
            },
          });
          const job = await enqueueTelegramOutboxTx(tx, {
            verificationRequestId: reset.id,
            verificationMessageId: tgMsg.id,
            holderId: item.holderId,
            chatId: link.telegramChatId,
            kind: "VERIFICATION_REQUEST",
            idempotencyKey: `vr:${reset.id}:${reset.reference}`,
            payload: { text, replyMarkup: { inline_keyboard: keyboard } },
            now,
          });
          outboxId = job.id;
        }

        const full = await tx.verificationRequest.findUniqueOrThrow({
          where: { id: reset.id },
          include,
        });
        return { full, outboxId };
      }, VERIFICATION_TX_OPTIONS);
      row = renewed.full;
      queuedOutboxId = renewed.outboxId;
      createdNew = true;
    } else {
      throw new VerificationServiceError(
        409,
        "CONFLICT",
        `A verification request for this holder already exists in status ${existing.status}.`,
        { verificationId: existing.id, reference: existing.reference },
      );
    }
  } else {
    const newReference = createReference("V");
    const createdBundle = await db.$transaction(async (tx) => {
      const created = await tx.verificationRequest.create({
        data: {
          reference: newReference,
          requestId: request.id,
          holderId: item.holderId,
          inventoryItemId: item.id,
          status: "PENDING",
          requestedQuantity: request.quantity,
          requestedAt: now,
          expiresAt: new Date(now.getTime() + ttlMinutes * 60 * 1000),
          notificationStatus: "NOT_SENT",
          notificationChatId: link?.telegramChatId ?? null,
          engineerReadAt: actorRole === "ENGINEER" ? telegramMsgAt : null,
          holderReadAt: null,
          lastMessageAt: canSendTelegram ? telegramMsgAt : now,
          lastMessageSenderRole: actorRole,
        },
        include,
      });
      await tx.auditLog.create({
        data: {
          action: "verification.requested",
          entityType: "VerificationRequest",
          entityId: created.id,
          actorId: params.actor.id,
          summary: `Verification ${created.reference} requested for request ${request.reference} and holder ${item.holder.code}.`,
          metadata: {
            reference: created.reference,
            requestId: request.id,
            requestReference: request.reference,
            holderId: item.holderId,
            holderCode: item.holder.code,
            inventoryItemId: item.id,
            requestedQuantity: request.quantity,
            expiresAt: created.expiresAt.toISOString(),
            actor: params.actor.name,
          },
        },
      });
      await tx.verificationMessage.create({
        data: {
          verificationRequestId: created.id,
          senderUserId: params.actor.id,
          senderLabel: params.actor.name.slice(0, 160),
          senderRole: actorRole,
          channel: "IN_APP",
          direction: "OUTBOUND",
          content: `Physical stock verification ${created.reference} requested for ${item.designation} (${request.quantity} pcs).`,
          deliveryStatus: canSendTelegram ? "SENT" : "IN_APP_ONLY",
          metadata: {
            reference: created.reference,
            requestReference: request.reference,
            designation: item.designation,
            requestedQuantity: request.quantity,
          },
          createdAt: now,
        },
      });

      let outboxId: string | null = null;
      if (canSendTelegram && link) {
        const text = buildVerificationMessage({ reference: created.reference, request, item });
        const keyboard = buildVerificationKeyboard(created.id);
        const tgMsg = await tx.verificationMessage.create({
          data: {
            verificationRequestId: created.id,
            senderUserId: null,
            senderLabel: "SpareAid Telegram Bot",
            senderRole: "SYSTEM",
            channel: "TELEGRAM",
            direction: "OUTBOUND",
            content: text,
            deliveryStatus: "SENT",
            externalChatId: link.telegramChatId,
            createdAt: telegramMsgAt,
          },
        });
        const job = await enqueueTelegramOutboxTx(tx, {
          verificationRequestId: created.id,
          verificationMessageId: tgMsg.id,
          holderId: item.holderId,
          chatId: link.telegramChatId,
          kind: "VERIFICATION_REQUEST",
          idempotencyKey: `vr:${created.id}:${created.reference}`,
          payload: { text, replyMarkup: { inline_keyboard: keyboard } },
          now,
        });
        outboxId = job.id;
      }

      const full = await tx.verificationRequest.findUniqueOrThrow({
        where: { id: created.id },
        include,
      });
      return { full, outboxId };
    }, VERIFICATION_TX_OPTIONS);
    row = createdBundle.full;
    queuedOutboxId = createdBundle.outboxId;
    createdNew = true;
  }

  // Optional Telegram delivery via transactional outbox: failures never cancel the in-app request.
  if (!link || !telegramConfig || !queuedOutboxId) {
    return {
      verification: serializeVerificationForEngineer(row, now),
      reused: !createdNew,
      sent: false,
      channel: "in_app",
    };
  }

  const flush = await flushTelegramOutbox(db, {
    outboxId: queuedOutboxId,
    config: telegramConfig,
    ignoreBackoff: true,
    includeFailed: true,
    immediateAttempts: telegramConfig.maxSendAttempts,
    now,
  });

  const latestRow = await db.verificationRequest.findUniqueOrThrow({
    where: { id: row.id },
    include,
  });

  if (flush.sent > 0) {
    return {
      verification: serializeVerificationForEngineer(latestRow, now),
      reused: !createdNew,
      sent: true,
      channel: "telegram",
    };
  }

  return {
    verification: serializeVerificationForEngineer(latestRow, now),
    reused: !createdNew,
    sent: false,
    channel: "in_app",
    notificationWarning:
      "Telegram notification failed; the verification request remains open in the SpareAid in-app queue.",
  };
}
