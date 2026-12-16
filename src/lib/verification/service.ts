import type { Prisma, PrismaClient } from "@prisma/client";
import type { ApiErrorCode } from "../http.ts";
import { createMatchService } from "../matching-service/service.ts";
import { createPrismaMatchRepository } from "../matching-service/prisma-repository.ts";
import { createReference } from "../reference.ts";
import { expireOverdueReservationsForItemTx } from "../reservations/service.ts";
import {
  getTelegramConfig,
  TelegramConfigError,
} from "../telegram/config.ts";
import {
  sendTelegramMessageWithRetry,
  TelegramDeliveryError,
  type TelegramInlineKeyboard,
} from "../telegram/client.ts";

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
} satisfies Prisma.VerificationRequestInclude;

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
      return true;
    });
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

export type FinalizeResponseInput = {
  verificationRequestId: string;
  link: {
    id: string;
    holderId: string;
    telegramUserId: string;
    telegramChatId: string;
    telegramUsername: string | null;
    telegramDisplayName: string | null;
  };
  outcome: "CONFIRMED" | "PARTIALLY_AVAILABLE" | "UNAVAILABLE" | "NEEDS_CLARIFICATION";
  confirmedDesignation?: string | null;
  confirmedQuantity?: number | null;
  confirmedCondition?: "NEW" | "USED" | "REFURBISHED" | "DAMAGED" | "UNKNOWN" | null;
  note?: string | null;
  now?: Date;
};

export class VerificationAnswerError extends Error {
  reason: "NOT_FOUND" | "FORBIDDEN" | "EXPIRED" | "ALREADY_ANSWERED" | "NOT_PENDING";

  constructor(
    reason: "NOT_FOUND" | "FORBIDDEN" | "EXPIRED" | "ALREADY_ANSWERED" | "NOT_PENDING",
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

/**
 * Execute verification response finalization inside an existing database
 * transaction so Telegram webhook update completion, verification response,
 * inventory update, and audit logs commit or roll back atomically.
 */
export async function finalizeVerificationResponseTx(
  tx: Prisma.TransactionClient,
  input: FinalizeResponseInput,
): Promise<FinalizeVerificationOutcome> {
  const now = input.now ?? new Date();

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
  // Holder-level authorization: the linked chat must own this request.
  if (row.holderId !== input.link.holderId) {
    return {
      ok: false,
      reason: "FORBIDDEN",
      message: "This Telegram account is not linked to the holder for this request.",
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
    return {
      ok: false,
      reason: "EXPIRED",
      message: "This verification request has expired. No stock was changed.",
    };
  }

  let item = row.inventoryItem;
  if (item) {
    // Serialize against concurrent reservations and expire overdue holds first
    // so Telegram confirmation never violates reservedQuantity <= confirmedQuantity.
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

  if (
    (input.outcome === "CONFIRMED" || input.outcome === "PARTIALLY_AVAILABLE") &&
    (quantity === null || !item)
  ) {
    return {
      ok: false,
      reason: "NOT_PENDING",
      message: "A confirmation needs a stock record and quantity.",
    };
  }

  if (input.outcome === "UNAVAILABLE" && item && item.reservedQuantity > 0) {
    return {
      ok: false,
      reason: "NOT_PENDING",
      message: "This stock has active reservations. Contact the coordinator for assistance.",
    };
  }

  if (
    (input.outcome === "CONFIRMED" || input.outcome === "PARTIALLY_AVAILABLE") &&
    item &&
    quantity !== null &&
    quantity < item.reservedQuantity
  ) {
    return {
      ok: false,
      reason: "NOT_PENDING",
      message: `Reported quantity (${quantity} pcs) cannot be lower than active reservations (${item.reservedQuantity} pcs).`,
    };
  }

  const verifiedBy = formatTelegramIdentity(input.link);
  const status = input.outcome;

  await tx.verificationRequest.update({
    where: { id: row.id },
    data: {
      status,
      confirmedDesignation: input.confirmedDesignation ?? null,
      confirmedQuantity: quantity,
      confirmedCondition: input.confirmedCondition ?? null,
      responseNote: input.note ?? null,
      responseSource: "telegram",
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
      telegramAccountLinkId: input.link.id,
      outcome: input.outcome,
      confirmedDesignation: input.confirmedDesignation ?? null,
      confirmedQuantity: quantity,
      confirmedCondition: input.confirmedCondition ?? null,
      note: input.note ?? null,
      source: "telegram",
      responderTelegramUserId: input.link.telegramUserId,
      responderTelegramChatId: input.link.telegramChatId,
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
      // Holder-confirmed stock. reservedQuantity is deliberately untouched:
      // Telegram never reserves or releases stock.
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
      actorId: null,
      summary: `Holder ${row.holder.code} answered verification ${row.reference} via Telegram: ${input.outcome}.`,
      metadata: {
        verificationRequestId: row.id,
        reference: row.reference,
        requestId: row.requestId,
        holderId: row.holderId,
        inventoryItemId: row.inventoryItemId,
        telegramAccountLinkId: input.link.id,
        telegramUserId: input.link.telegramUserId,
        telegramChatId: input.link.telegramChatId,
        outcome: input.outcome,
        confirmedDesignation: input.confirmedDesignation ?? null,
        confirmedQuantity: quantity,
        confirmedCondition: input.confirmedCondition ?? null,
        note: input.note ?? null,
        source: "telegram",
        respondedAt: now.toISOString(),
      },
    },
  });

  if (inventoryUpdated && item) {
    await tx.auditLog.create({
      data: {
        action: "inventory.telegram.verified",
        entityType: "InventoryItem",
        entityId: item.id,
        actorId: null,
        summary: `Holder ${row.holder.code} reported stock for ${item.designation} via Telegram.`,
        metadata: {
          inventoryItemId: item.id,
          verificationRequestId: row.id,
          reference: row.reference,
          requestId: row.requestId,
          holderId: row.holderId,
          telegramAccountLinkId: input.link.id,
          outcome: input.outcome,
          confirmedQuantity: quantity,
          confirmedCondition: input.confirmedCondition ?? null,
          lastVerifiedAt: now.toISOString(),
          lastVerifiedBy: verifiedBy,
          reservedQuantity: item.reservedQuantity,
          source: "telegram",
          note: "Holder-reported stock. Not genuine-product verification, not interchangeability and not a reservation.",
        },
      },
    });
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
    const outcome = await db.$transaction((tx) =>
      finalizeVerificationResponseTx(tx, input),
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

// ------------------------------------------------- request creation ---

type Actor = { id: string; name: string };

export type CreateVerificationResult = {
  verification: ReturnType<typeof serializeVerificationForEngineer>;
  reused: boolean;
  sent: boolean;
};

/** Create or retry a verification request for one eligible MA-1.2 match. */
export async function createVerificationRequest(
  db: PrismaClient,
  params: { requestId: string; inventoryItemId: string; actor: Actor },
): Promise<CreateVerificationResult> {
  const now = new Date();

  let config;
  try {
    config = getTelegramConfig();
  } catch (error) {
    if (error instanceof TelegramConfigError) {
      throw new VerificationServiceError(503, "SERVICE_UNAVAILABLE", error.message);
    }
    throw error;
  }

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
  if (!link) {
    throw new VerificationServiceError(
      409,
      "CONFLICT",
      `Holder ${item.holder.code} has no linked Telegram account. The holder must connect Telegram first.`,
    );
  }

  await expireOverdueVerifications(
    db,
    { requestId: request.id, holderId: item.holderId },
    now,
  );

  const include = verificationInclude;
  let existing = await db.verificationRequest.findUnique({
    where: { requestId_holderId: { requestId: request.id, holderId: item.holderId } },
    include,
  });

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
      if (existing.notificationStatus === "SENT") {
        // Do not send a second notification for the same active request.
        return {
          verification: serializeVerificationForEngineer(existing, now),
          reused: true,
          sent: false,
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
            expiresAt: new Date(
              now.getTime() + config.verificationTtlMinutes * 60 * 1000,
            ),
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
        return reset;
      });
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
          expiresAt: new Date(
            now.getTime() + config.verificationTtlMinutes * 60 * 1000,
          ),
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
      return created;
    });
    createdNew = true;
  }

  const text = buildVerificationMessage({
    reference: row.reference,
    request,
    item,
  });
  const keyboard = buildVerificationKeyboard(row.id);

  try {
    const delivery = await sendTelegramMessageWithRetry(config, {
      chatId: link.telegramChatId,
      text,
      replyMarkup: { inline_keyboard: keyboard },
    });

    const updated = await db.$transaction(async (tx) => {
      const saved = await tx.verificationRequest.update({
        where: { id: row.id },
        data: {
          notificationStatus: "SENT",
          notificationAttempts: { increment: delivery.attempts },
          notificationMessageId: delivery.messageId,
          notificationChatId: link.telegramChatId,
          notificationSentAt: new Date(),
          notificationError: null,
        },
        include,
      });
      await tx.auditLog.create({
        data: {
          action: "verification.notification.sent",
          entityType: "VerificationRequest",
          entityId: row.id,
          actorId: params.actor.id,
          summary: `Telegram stock check ${saved.reference} sent to holder ${item.holder.code}.`,
          metadata: {
            verificationRequestId: saved.id,
            reference: saved.reference,
            requestId: request.id,
            holderId: item.holderId,
            inventoryItemId: item.id,
            messageId: delivery.messageId,
            attempts: delivery.attempts,
          },
        },
      });
      return saved;
    });

    return {
      verification: serializeVerificationForEngineer(updated, now),
      reused: !createdNew,
      sent: true,
    };
  } catch (error) {
    const attempts = error instanceof TelegramDeliveryError ? error.attempts : 1;
    const safeMessage =
      "Telegram delivery failed. Check the bot configuration and try again.";
    await db.$transaction(async (tx) => {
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
          summary: `Telegram stock check ${row.reference} could not be sent to holder ${item.holder.code}.`,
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
    });
    throw new VerificationServiceError(
      502,
      "SERVICE_UNAVAILABLE",
      `${safeMessage} The request was saved and can be retried.`,
      { verificationId: row.id, reference: row.reference },
    );
  }
}
