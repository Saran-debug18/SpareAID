import type { Prisma, PrismaClient, UserRole } from "@prisma/client";
import type { ApiErrorCode } from "../http.ts";
import { createMatchService } from "../matching-service/service.ts";
import { createPrismaMatchRepository } from "../matching-service/prisma-repository.ts";
import { normalizeDesignation } from "../normalize.ts";
import { createReference } from "../reference.ts";
import { expireOverdueReservationsForItemTx } from "../reservations/service.ts";
import {
  getTelegramConfig,
  getTelegramLinkConfig,
  TELEGRAM_DEFAULT_VERIFICATION_TTL_MINUTES,
  type TelegramConfig,
} from "../telegram/config.ts";
import {
  sendTelegramMessageWithRetry,
  TelegramDeliveryError,
  type TelegramInlineKeyboard,
} from "../telegram/client.ts";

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

export function serializeVerificationForHolder(
  row: VerificationRequestWithRelations,
  now: Date = new Date(),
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

export function serializeVerificationForEngineer(
  row: VerificationRequestWithRelations,
  now: Date = new Date(),
) {
  return {
    ...serializeVerificationForHolder(row, now),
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
    select: {
      id: true,
      reference: true,
      requestId: true,
      holderId: true,
      inventoryItemId: true,
      expiresAt: true,
    },
  });

  let expired = 0;
  for (const row of rows) {
    const changed = await db.$transaction(async (tx) => {
      const result = await tx.verificationRequest.updateMany({
        where: { id: row.id, status: "PENDING", expiresAt: { lte: now } },
        data: {
          status: "TIMED_OUT",
          conversationStep: "NONE",
          conversationAction: null,
          conversationUpdatedAt: now,
        },
      });
      if (result.count !== 1) return false;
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
          content: `Verification ${row.reference} expired without a holder answer.`,
          deliveryStatus: "EXPIRED",
        },
      });
      return true;
    }, VERIFICATION_TX_OPTIONS);
    if (changed) expired += 1;
  }
  return expired;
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
    const row = await finalizeVerificationResponse(db, {
      verificationRequestId: params.verificationRequestId,
      responderUser: params.responderUser,
      outcome: params.outcome,
      confirmedDesignation: params.confirmedDesignation,
      confirmedQuantity: params.confirmedQuantity,
      confirmedCondition: params.confirmedCondition,
      note: params.note,
      now: params.now,
    });
    return serializeVerificationForHolder(row, params.now ?? new Date());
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

/**
 * Append a message tied strictly to an existing VerificationRequest.
 * Plain messages never alter stock quantities or verification outcomes.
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

  return db.$transaction(async (tx) => {
    const vr = await tx.verificationRequest.findUnique({
      where: { id: params.verificationRequestId },
      select: {
        id: true,
        reference: true,
        holderId: true,
        requestId: true,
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

    const msg = await tx.verificationMessage.create({
      data: {
        verificationRequestId: vr.id,
        senderUserId: params.user.id,
        senderLabel: params.user.name.slice(0, 160),
        senderRole: params.user.role,
        channel: "IN_APP",
        direction: params.user.role === "HOLDER" ? "INBOUND" : "OUTBOUND",
        content: cleanContent,
        deliveryStatus: "IN_APP_ONLY",
        createdAt: now,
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
        },
      },
    });

    return serializeVerificationMessage(msg);
  }, VERIFICATION_TX_OPTIONS);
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

function optionalTelegramConfig(): TelegramConfig | null {
  try {
    return getTelegramConfig();
  } catch {
    return null;
  }
}

/**
 * Create or retry a physical verification request for one eligible MA-1.2 match.
 * Works completely without Telegram; when Telegram is configured and the holder
 * has a linked chat, an optional Telegram notification is also sent without
 * ever blocking creation or in-app handling on delivery failures.
 */
export async function createVerificationRequest(
  db: PrismaClient,
  params: { requestId: string; inventoryItemId: string; actor: Actor },
): Promise<CreateVerificationResult> {
  const now = new Date();
  const ttlMinutes = verificationTtlMinutes();
  const telegramConfig = optionalTelegramConfig();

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
      row = existing;
    } else if (existing.status === "TIMED_OUT" || existing.status === "CANCELLED") {
      row = await db.$transaction(async (tx) => {
        const reset = await tx.verificationRequest.update({
          where: { id: existing.id },
          data: {
            reference: createReference("V"),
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
            notificationChatId: null,
            notificationSentAt: null,
            notificationError: null,
            conversationStep: "NONE",
            conversationAction: null,
            draftDesignation: null,
            draftQuantity: null,
            draftCondition: null,
            conversationUpdatedAt: null,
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
            deliveryStatus: canSendTelegram ? "PENDING_TELEGRAM" : "IN_APP_ONLY",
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
        return tx.verificationRequest.findUniqueOrThrow({
          where: { id: reset.id },
          include,
        });
      }, VERIFICATION_TX_OPTIONS);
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
    row = await db.$transaction(async (tx) => {
      const created = await tx.verificationRequest.create({
        data: {
          reference: createReference("V"),
          requestId: request.id,
          holderId: item.holderId,
          inventoryItemId: item.id,
          status: "PENDING",
          requestedQuantity: request.quantity,
          requestedAt: now,
          expiresAt: new Date(now.getTime() + ttlMinutes * 60 * 1000),
          notificationStatus: "NOT_SENT",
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
          deliveryStatus: canSendTelegram ? "PENDING_TELEGRAM" : "IN_APP_ONLY",
          metadata: {
            reference: created.reference,
            requestReference: request.reference,
            designation: item.designation,
            requestedQuantity: request.quantity,
          },
          createdAt: now,
        },
      });
      return tx.verificationRequest.findUniqueOrThrow({
        where: { id: created.id },
        include,
      });
    }, VERIFICATION_TX_OPTIONS);
    createdNew = true;
  }

  // Optional Telegram notification: failures never cancel the persisted in-app request.
  if (!link || !telegramConfig) {
    return {
      verification: serializeVerificationForEngineer(row, now),
      reused: !createdNew,
      sent: false,
      channel: "in_app",
    };
  }

  const text = buildVerificationMessage({
    reference: row.reference,
    request,
    item,
  });
  const keyboard = buildVerificationKeyboard(row.id);

  try {
    const delivery = await sendTelegramMessageWithRetry(telegramConfig, {
      chatId: link.telegramChatId,
      text,
      replyMarkup: { inline_keyboard: keyboard },
    });

    const updated = await db.$transaction(async (tx) => {
      await tx.verificationRequest.update({
        where: { id: row.id },
        data: {
          notificationStatus: "SENT",
          notificationAttempts: { increment: delivery.attempts },
          notificationMessageId: delivery.messageId,
          notificationChatId: link.telegramChatId,
          notificationSentAt: new Date(),
          notificationError: null,
        },
      });
      await tx.auditLog.create({
        data: {
          action: "verification.notification.sent",
          entityType: "VerificationRequest",
          entityId: row.id,
          actorId: params.actor.id,
          summary: `Telegram stock check ${row.reference} sent to holder ${item.holder.code}.`,
          metadata: {
            verificationRequestId: row.id,
            reference: row.reference,
            requestId: request.id,
            holderId: item.holderId,
            inventoryItemId: item.id,
            messageId: delivery.messageId,
            attempts: delivery.attempts,
          },
        },
      });
      await tx.verificationMessage.create({
        data: {
          verificationRequestId: row.id,
          senderUserId: null,
          senderLabel: "SpareAid Telegram Bot",
          senderRole: "SYSTEM",
          channel: "TELEGRAM",
          direction: "OUTBOUND",
          content: text,
          deliveryStatus: "SENT",
          externalMessageId: delivery.messageId,
          externalChatId: link.telegramChatId,
        },
      });
      return tx.verificationRequest.findUniqueOrThrow({
        where: { id: row.id },
        include,
      });
    }, VERIFICATION_TX_OPTIONS);

    return {
      verification: serializeVerificationForEngineer(updated, now),
      reused: !createdNew,
      sent: true,
      channel: "telegram",
    };
  } catch (error) {
    const attempts = error instanceof TelegramDeliveryError ? error.attempts : 1;
    const safeMessage =
      "Telegram notification failed; the verification request remains open in the SpareAid in-app queue.";
    const failedRow = await db.$transaction(async (tx) => {
      await tx.verificationRequest.update({
        where: { id: row.id },
        data: {
          notificationStatus: "FAILED",
          notificationAttempts: { increment: attempts },
          notificationChatId: link.telegramChatId,
          notificationError: safeMessage,
        },
      });
      await tx.auditLog.create({
        data: {
          action: "verification.notification.failed",
          entityType: "VerificationRequest",
          entityId: row.id,
          actorId: params.actor.id,
          summary: `Telegram notification for ${row.reference} failed; kept active in-app for holder ${item.holder.code}.`,
          metadata: {
            verificationRequestId: row.id,
            reference: row.reference,
            requestId: request.id,
            holderId: item.holderId,
            inventoryItemId: item.id,
            attempts,
            error: safeMessage,
          },
        },
      });
      await tx.verificationMessage.create({
        data: {
          verificationRequestId: row.id,
          senderUserId: null,
          senderLabel: "SpareAid Telegram Bot",
          senderRole: "SYSTEM",
          channel: "TELEGRAM",
          direction: "OUTBOUND",
          content: safeMessage,
          deliveryStatus: "FAILED",
          externalChatId: link.telegramChatId,
        },
      });
      return tx.verificationRequest.findUniqueOrThrow({
        where: { id: row.id },
        include,
      });
    }, VERIFICATION_TX_OPTIONS);

    return {
      verification: serializeVerificationForEngineer(failedRow, now),
      reused: !createdNew,
      sent: false,
      channel: "in_app",
      notificationWarning: safeMessage,
    };
  }
}
