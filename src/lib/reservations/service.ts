import { Prisma, type PrismaClient, type ReservationStatus } from "@prisma/client";
import type { SessionUser } from "../auth.ts";
import type { ApiErrorCode } from "../http.ts";
import { freshnessOf } from "../inventory-shared.ts";
import { matchRequest } from "../matching/engine.ts";
import type { EngineerAcknowledgement } from "../matching/types.ts";
import { toInventoryPart, toRequestPart } from "../matching-service/adapter.ts";
import { DEFAULT_STALE_AFTER_DAYS } from "../matching-service/service.ts";
import { createReference } from "../reference.ts";
import type { ReservationCreateInput } from "../validation/reservation.ts";

/**
 * Concurrency-safe reservation service.
 *
 * Stock allocation, cancellation, completion, and overdue expiry all serialize
 * on the InventoryItem row (`SELECT ... FOR UPDATE`) before touching
 * Reservation rows or updating `InventoryItem.reservedQuantity`.
 *
 * Design invariants:
 *   1. `reservedQuantity` never exceeds `confirmedQuantity` (also enforced in DB).
 *   2. Holder-reported stock is never marked as physically verified.
 *   3. T3 engineering compatibility acknowledgement never implies physical stock verification.
 *   4. Overdue ACTIVE reservations are expired transactionally inside stock
 *      allocation and mutation paths so stock accounting is never stale even
 *      without a background cron run.
 *   5. Stock release happens at most once (`stockReleasedAt IS NULL` guard).
 */

export const DEFAULT_RESERVATION_HOLD_MINUTES = 30;
const RESERVATION_TX_OPTIONS = { maxWait: 20_000, timeout: 20_000 } as const;

export class ReservationServiceError extends Error {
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
    this.name = "ReservationServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const reservationInclude = {
  request: {
    select: {
      id: true,
      reference: true,
      designation: true,
      manufacturer: true,
      quantity: true,
      urgency: true,
      status: true,
      machineLine: true,
    },
  },
  engineer: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
  holder: {
    select: {
      id: true,
      code: true,
      name: true,
      area: true,
      city: true,
      country: true,
      active: true,
    },
  },
  inventoryItem: {
    select: {
      id: true,
      designation: true,
      manufacturer: true,
      condition: true,
      boreMm: true,
      outerDiameterMm: true,
      widthMm: true,
      recordedQuantity: true,
      confirmedQuantity: true,
      physicallyVerifiedQuantity: true,
      reservedQuantity: true,
      recordedAt: true,
      lastVerifiedAt: true,
      updatedAt: true,
    },
  },
  verificationRequest: {
    select: {
      id: true,
      reference: true,
      status: true,
      respondedAt: true,
    },
  },
} satisfies Prisma.ReservationInclude;

export type ReservationWithRelations = Prisma.ReservationGetPayload<{
  include: typeof reservationInclude;
}>;

export type SerializedReservation = {
  id: string;
  reference: string;
  status: ReservationStatus;
  quantity: number;
  holdMinutes: number;
  matchTier: string | null;
  t3Acknowledged: boolean;
  physicallyVerifiedAtReservation: boolean;
  stockVerificationBasis: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
  releasedAt: string | null;
  remainingSeconds: number;
  expired: boolean;
  request: {
    id: string;
    reference: string;
    designation: string;
    manufacturer: string | null;
    quantity: number;
    urgency: string;
    status: string;
    machineLine: string | null;
  };
  engineer: {
    id: string;
    name: string;
    email?: string;
  };
  holder: {
    id: string;
    code: string;
    name: string;
    area: string | null;
    city: string | null;
    country: string | null;
    active: boolean;
  };
  inventoryItem: {
    id: string;
    designation: string;
    manufacturer: string;
    condition: string;
    boreMm: number | null;
    outerDiameterMm: number | null;
    widthMm: number | null;
    reportedQuantity: number;
    confirmedQuantity: number;
    physicallyVerifiedQuantity: number | null;
    reservedQuantity: number;
    remainingReservableQuantity: number;
    physicallyVerified: boolean;
    lastVerifiedAt: string | null;
  };
  verification: {
    id: string;
    reference: string;
    status: string;
    respondedAt: string | null;
  } | null;
};

export function serializeReservation(
  row: ReservationWithRelations,
  viewerRole: SessionUser["role"],
  now: Date = new Date(),
): SerializedReservation {
  const remainingMs = Math.max(0, row.expiresAt.getTime() - now.getTime());
  const remainingSeconds =
    row.status === "ACTIVE" ? Math.ceil(remainingMs / 1000) : 0;
  const remainingReservable = Math.max(
    0,
    row.inventoryItem.confirmedQuantity - row.inventoryItem.reservedQuantity,
  );
  const freshness = freshnessOf(
    {
      recordedAt: row.inventoryItem.recordedAt,
      lastVerifiedAt: row.inventoryItem.lastVerifiedAt,
    },
    now,
    DEFAULT_STALE_AFTER_DAYS,
  );
  const itemPhysicallyVerified =
    row.inventoryItem.physicallyVerifiedQuantity !== null &&
    row.inventoryItem.lastVerifiedAt !== null &&
    !freshness.stale;

  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    quantity: row.quantity,
    holdMinutes: row.holdMinutes,
    matchTier: row.matchTier,
    t3Acknowledged: row.t3Acknowledged,
    physicallyVerifiedAtReservation: row.physicallyVerifiedAtReservation,
    stockVerificationBasis: row.stockVerificationBasis,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    expiredAt: row.expiredAt ? row.expiredAt.toISOString() : null,
    releasedAt: row.releasedAt ? row.releasedAt.toISOString() : null,
    remainingSeconds,
    expired: row.status === "EXPIRED",
    request: {
      id: row.request.id,
      reference: row.request.reference,
      designation: row.request.designation,
      manufacturer: row.request.manufacturer,
      quantity: row.request.quantity,
      urgency: row.request.urgency,
      status: row.request.status,
      machineLine: row.request.machineLine,
    },
    engineer:
      viewerRole === "HOLDER"
        ? { id: row.engineer.id, name: row.engineer.name }
        : {
            id: row.engineer.id,
            name: row.engineer.name,
            email: row.engineer.email,
          },
    holder: {
      id: row.holder.id,
      code: row.holder.code,
      name: row.holder.name,
      area: row.holder.area,
      city: row.holder.city,
      country: row.holder.country,
      active: row.holder.active,
    },
    inventoryItem: {
      id: row.inventoryItem.id,
      designation: row.inventoryItem.designation,
      manufacturer: row.inventoryItem.manufacturer,
      condition: row.inventoryItem.condition,
      boreMm: row.inventoryItem.boreMm,
      outerDiameterMm: row.inventoryItem.outerDiameterMm,
      widthMm: row.inventoryItem.widthMm,
      reportedQuantity: row.inventoryItem.recordedQuantity,
      confirmedQuantity: row.inventoryItem.confirmedQuantity,
      physicallyVerifiedQuantity: row.inventoryItem.physicallyVerifiedQuantity,
      reservedQuantity: row.inventoryItem.reservedQuantity,
      remainingReservableQuantity: remainingReservable,
      physicallyVerified: itemPhysicallyVerified,
      lastVerifiedAt: row.inventoryItem.lastVerifiedAt
        ? row.inventoryItem.lastVerifiedAt.toISOString()
        : null,
    },
    verification: row.verificationRequest
      ? {
          id: row.verificationRequest.id,
          reference: row.verificationRequest.reference,
          status: row.verificationRequest.status,
          respondedAt: row.verificationRequest.respondedAt
            ? row.verificationRequest.respondedAt.toISOString()
            : null,
        }
      : null,
  };
}

type LockedInventoryItem = {
  id: string;
  holderId: string;
  designation: string;
  normalizedDesignation: string;
  manufacturer: string;
  boreMm: number | null;
  outerDiameterMm: number | null;
  widthMm: number | null;
  condition: string;
  recordedQuantity: number;
  confirmedQuantity: number;
  physicallyVerifiedQuantity: number | null;
  reservedQuantity: number;
  recordedAt: Date;
  lastVerifiedAt: Date | null;
  updatedAt: Date;
  holderCode: string;
  holderName: string;
  holderArea: string | null;
  holderCity: string | null;
  holderCountry: string | null;
  holderActive: boolean;
};

async function lockInventoryItemTx(
  tx: Prisma.TransactionClient,
  inventoryItemId: string,
): Promise<LockedInventoryItem | null> {
  const rows = await tx.$queryRaw<LockedInventoryItem[]>`
    SELECT i."id",
           i."holderId",
           i."designation",
           i."normalizedDesignation",
           i."manufacturer",
           i."boreMm",
           i."outerDiameterMm",
           i."widthMm",
           i."condition"::text AS "condition",
           i."recordedQuantity",
           i."confirmedQuantity",
           i."physicallyVerifiedQuantity",
           i."reservedQuantity",
           i."recordedAt",
           i."lastVerifiedAt",
           i."updatedAt",
           h."code" AS "holderCode",
           h."name" AS "holderName",
           h."area" AS "holderArea",
           h."city" AS "holderCity",
           h."country" AS "holderCountry",
           h."active" AS "holderActive"
    FROM "InventoryItem" i
    INNER JOIN "Holder" h ON h."id" = i."holderId"
    WHERE i."id" = ${inventoryItemId}
    FOR UPDATE OF i
  `;
  return rows[0] ?? null;
}

async function refreshSpareRequestStatusTx(
  tx: Prisma.TransactionClient,
  requestId: string,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE "SpareRequest" sr
    SET "status" = CASE
      WHEN agg."completedQty" >= sr."quantity" AND agg."activeCount" = 0
        THEN 'FULFILLED'::"RequestStatus"
      WHEN agg."activeCount" > 0
        THEN 'RESERVED'::"RequestStatus"
      WHEN sr."status" = 'RESERVED'::"RequestStatus"
        THEN CASE
          WHEN agg."completedQty" > 0 THEN 'RESERVED'::"RequestStatus"
          ELSE 'SOURCING'::"RequestStatus"
        END
      ELSE sr."status"
    END,
        "updatedAt" = NOW()
    FROM (
      SELECT COUNT(*) FILTER (WHERE "status" = 'ACTIVE'::"ReservationStatus")::int AS "activeCount",
             COALESCE(SUM("quantity") FILTER (WHERE "status" = 'COMPLETED'::"ReservationStatus"), 0)::int AS "completedQty"
      FROM "Reservation"
      WHERE "requestId" = ${requestId}
    ) agg
    WHERE sr."id" = ${requestId}
      AND sr."status" NOT IN ('CANCELLED'::"RequestStatus", 'CLOSED'::"RequestStatus")
  `;
}

/**
 * Expire all overdue ACTIVE reservations for an already-locked InventoryItem.
 *
 * Caller MUST hold `FOR UPDATE` on the InventoryItem row. Each overdue hold is
 * transitioned atomically with `stockReleasedAt IS NULL` so stock is released
 * at most once.
 */
export async function expireOverdueReservationsForItemTx(
  tx: Prisma.TransactionClient,
  inventoryItemId: string,
  now: Date = new Date(),
): Promise<{ expiredCount: number; releasedQuantity: number }> {
  const overdue = await tx.$queryRaw<
    {
      id: string;
      reference: string;
      requestId: string;
      engineerId: string;
      holderId: string;
      quantity: number;
      expiresAt: Date;
    }[]
  >`
    SELECT "id", "reference", "requestId", "engineerId", "holderId", "quantity", "expiresAt"
    FROM "Reservation"
    WHERE "inventoryItemId" = ${inventoryItemId}
      AND "status" = 'ACTIVE'::"ReservationStatus"
      AND "expiresAt" <= ${now}
    ORDER BY "createdAt" ASC, "id" ASC
    FOR UPDATE
  `;

  if (overdue.length === 0) {
    return { expiredCount: 0, releasedQuantity: 0 };
  }

  let expiredCount = 0;
  let releasedQuantity = 0;
  const affectedRequestIds = new Set<string>();
  const auditEntries: {
    action: string;
    entityType: string;
    entityId: string;
    actorId: null;
    summary: string;
    metadata: Record<string, unknown>;
  }[] = [];

  for (const row of overdue) {
    const updated = await tx.reservation.updateMany({
      where: {
        id: row.id,
        status: "ACTIVE",
        stockReleasedAt: null,
      },
      data: {
        status: "EXPIRED",
        expiredAt: now,
        releasedAt: now,
        stockReleasedAt: now,
      },
    });
    if (updated.count !== 1) continue;

    expiredCount += 1;
    releasedQuantity += row.quantity;
    affectedRequestIds.add(row.requestId);

    auditEntries.push({
      action: "reservation.expired",
      entityType: "Reservation",
      entityId: row.id,
      actorId: null,
      summary: `Reservation ${row.reference} expired after its hold window; ${row.quantity} pcs released.`,
      metadata: {
        reservationId: row.id,
        reference: row.reference,
        requestId: row.requestId,
        engineerId: row.engineerId,
        holderId: row.holderId,
        inventoryItemId,
        quantityReleased: row.quantity,
        expiresAt: row.expiresAt.toISOString(),
        expiredAt: now.toISOString(),
      },
    });
  }

  if (auditEntries.length > 0) {
    await tx.auditLog.createMany({
      data: auditEntries.map((entry) => ({
        ...entry,
        metadata: entry.metadata as Prisma.InputJsonValue,
      })),
    });
  }

  if (releasedQuantity > 0) {
    await tx.$executeRaw`
      UPDATE "InventoryItem"
      SET "reservedQuantity" = GREATEST(0, "reservedQuantity" - ${releasedQuantity}),
          "updatedAt" = ${now}
      WHERE "id" = ${inventoryItemId}
    `;
  }

  for (const requestId of affectedRequestIds) {
    await refreshSpareRequestStatusTx(tx, requestId);
  }

  return { expiredCount, releasedQuantity };
}

/**
 * Expire overdue ACTIVE reservations across matching inventory items.
 *
 * Locks each InventoryItem in deterministic order before expiring its holds so
 * concurrent reservation, cancel, and complete transactions never deadlock.
 */
export async function expireOverdueReservations(
  db: PrismaClient,
  filter: {
    id?: string;
    engineerId?: string;
    holderId?: string;
    requestId?: string;
    inventoryItemId?: string;
  } = {},
  now: Date = new Date(),
): Promise<{ expiredCount: number; releasedQuantity: number }> {
  const candidates = await db.reservation.findMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lte: now },
      ...(filter.id ? { id: filter.id } : {}),
      ...(filter.engineerId ? { engineerId: filter.engineerId } : {}),
      ...(filter.holderId ? { holderId: filter.holderId } : {}),
      ...(filter.requestId ? { requestId: filter.requestId } : {}),
      ...(filter.inventoryItemId
        ? { inventoryItemId: filter.inventoryItemId }
        : {}),
    },
    select: { inventoryItemId: true },
    distinct: ["inventoryItemId"],
    take: filter.inventoryItemId ? undefined : 50,
  });

  if (candidates.length === 0) {
    return { expiredCount: 0, releasedQuantity: 0 };
  }

  const itemIds = candidates
    .map((entry) => entry.inventoryItemId)
    .sort((a, b) => a.localeCompare(b));

  let expiredCount = 0;
  let releasedQuantity = 0;

  for (const itemId of itemIds) {
    const result = await db.$transaction(async (tx) => {
      const locked = await lockInventoryItemTx(tx, itemId);
      if (!locked) return { expiredCount: 0, releasedQuantity: 0 };
      return expireOverdueReservationsForItemTx(tx, itemId, now);
    }, RESERVATION_TX_OPTIONS);
    expiredCount += result.expiredCount;
    releasedQuantity += result.releasedQuantity;
  }

  return { expiredCount, releasedQuantity };
}

function assertIdempotencyPayloadMatch(
  existing: ReservationWithRelations,
  input: ReservationCreateInput,
) {
  if (
    existing.requestId !== input.requestId ||
    existing.inventoryItemId !== input.inventoryItemId ||
    existing.quantity !== input.quantity
  ) {
    throw new ReservationServiceError(
      409,
      "CONFLICT",
      "This idempotency key was already used for a different reservation request.",
    );
  }
}

function isUniqueIdempotencyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

/**
 * Create a 30-minute reservation atomically and safely under concurrency.
 */
export async function createReservation(
  db: PrismaClient,
  params: {
    actor: SessionUser;
    input: ReservationCreateInput;
    idempotencyKey?: string;
    now?: Date;
  },
): Promise<{ reservation: SerializedReservation; deduplicated: boolean }> {
  const { actor, input } = params;
  const now = params.now ?? new Date();
  const idempotencyKey = params.idempotencyKey ?? input.idempotencyKey;

  if (actor.role !== "ENGINEER" && actor.role !== "ADMIN") {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "Only engineer and administrator accounts can reserve inventory.",
    );
  }

  try {
    const result = await db.$transaction(async (tx) => {
      const lockedItem = await lockInventoryItemTx(tx, input.inventoryItemId);
      if (!lockedItem) {
        throw new ReservationServiceError(
          404,
          "NOT_FOUND",
          "The inventory item was not found.",
        );
      }

      // Check idempotency under the item lock so simultaneous duplicates never allocate stock twice.
      if (idempotencyKey) {
        const priorAfterLock = await tx.reservation.findUnique({
          where: {
            engineerId_idempotencyKey: {
              engineerId: actor.id,
              idempotencyKey,
            },
          },
          include: reservationInclude,
        });
        if (priorAfterLock) {
          assertIdempotencyPayloadMatch(priorAfterLock, input);
          return { row: priorAfterLock, deduplicated: true };
        }
      }

      // Expire overdue ACTIVE reservations on this locked item BEFORE checking
      // available stock. Only needed when reservedQuantity > 0.
      const expiry =
        lockedItem.reservedQuantity > 0
          ? await expireOverdueReservationsForItemTx(tx, lockedItem.id, now)
          : { expiredCount: 0, releasedQuantity: 0 };

      const freshItem =
        expiry.releasedQuantity > 0
          ? await tx.inventoryItem.findUniqueOrThrow({
              where: { id: lockedItem.id },
              select: {
                id: true,
                holderId: true,
                designation: true,
                normalizedDesignation: true,
                manufacturer: true,
                boreMm: true,
                outerDiameterMm: true,
                widthMm: true,
                condition: true,
                recordedQuantity: true,
                confirmedQuantity: true,
                physicallyVerifiedQuantity: true,
                reservedQuantity: true,
                recordedAt: true,
                lastVerifiedAt: true,
                updatedAt: true,
              },
            })
          : lockedItem;

      const request = await tx.spareRequest.findUnique({
        where: { id: input.requestId },
        select: {
          id: true,
          reference: true,
          requesterId: true,
          designation: true,
          normalizedDesignation: true,
          manufacturer: true,
          boreMm: true,
          outerDiameterMm: true,
          widthMm: true,
          quantity: true,
          urgency: true,
          status: true,
          machineLine: true,
          neededBy: true,
          createdAt: true,
          requester: { select: { email: true } },
        },
      });
      if (!request) {
        throw new ReservationServiceError(
          404,
          "NOT_FOUND",
          "No spare request exists with this id.",
        );
      }

      if (actor.role === "ENGINEER" && request.requesterId !== actor.id) {
        throw new ReservationServiceError(
          403,
          "FORBIDDEN",
          "An engineer can only reserve stock for their own spare requests.",
        );
      }

      if (
        request.status === "CANCELLED" ||
        request.status === "CLOSED" ||
        request.status === "FULFILLED"
      ) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          `Reservations cannot be created for a request in status ${request.status}.`,
        );
      }

      if (!lockedItem.holderActive) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          "The inventory holder is inactive and cannot accept reservations.",
        );
      }

      const inventoryRow = {
        id: freshItem.id,
        holderId: freshItem.holderId,
        designation: freshItem.designation,
        normalizedDesignation: freshItem.normalizedDesignation,
        manufacturer: freshItem.manufacturer,
        boreMm: freshItem.boreMm,
        outerDiameterMm: freshItem.outerDiameterMm,
        widthMm: freshItem.widthMm,
        condition: freshItem.condition,
        recordedQuantity: freshItem.recordedQuantity,
        confirmedQuantity: freshItem.confirmedQuantity,
        physicallyVerifiedQuantity: freshItem.physicallyVerifiedQuantity,
        reservedQuantity: freshItem.reservedQuantity,
        recordedAt: freshItem.recordedAt,
        lastVerifiedAt: freshItem.lastVerifiedAt,
        updatedAt: freshItem.updatedAt,
        holder: {
          id: lockedItem.holderId,
          code: lockedItem.holderCode,
          name: lockedItem.holderName,
          area: lockedItem.holderArea,
          city: lockedItem.holderCity,
          country: lockedItem.holderCountry,
          active: lockedItem.holderActive,
        },
      };

      const requestPart = toRequestPart(request);
      const inventoryPart = toInventoryPart(inventoryRow);
      let matchResult = matchRequest(requestPart, [inventoryPart], {
        crossReferences: [],
        engineerAcknowledgement: null,
      });

      // Only query audit log for T3 acknowledgement when the candidate actually
      // falls in T3 pendingAcknowledgement, avoiding an unnecessary DB round-trip on T1.
      if (matchResult.pendingAcknowledgement.some((c) => c.id === freshItem.id)) {
        const ackRow = await tx.auditLog.findFirst({
          where: {
            action: "request.matches.acknowledged",
            entityId: request.id,
          },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true, metadata: true },
        });
        const ackMeta = (ackRow?.metadata ?? {}) as Record<string, unknown>;
        const engineerAcknowledgement: EngineerAcknowledgement | null =
          ackRow &&
          typeof ackMeta.acknowledgedBy === "string" &&
          ackMeta.acknowledgedBy.length > 0
            ? {
                acknowledged: true,
                acknowledgedBy: ackMeta.acknowledgedBy,
                acknowledgedAt: ackRow.createdAt.toISOString(),
                ...(typeof ackMeta.note === "string" ? { note: ackMeta.note } : {}),
              }
            : null;
        if (engineerAcknowledgement) {
          matchResult = matchRequest(requestPart, [inventoryPart], {
            crossReferences: [],
            engineerAcknowledgement,
          });
        }
      }

      if (matchResult.pendingAcknowledgement.some((c) => c.id === freshItem.id)) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          "T3 qualified alternatives require explicit engineer acknowledgement before reservation.",
          { tier: "T3", requiresAcknowledgement: true },
        );
      }
      if (matchResult.unverified.some((c) => c.id === freshItem.id)) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          "T4 unverified candidates cannot be reserved.",
          { tier: "T4" },
        );
      }
      if (matchResult.rejected.some((c) => c.id === freshItem.id)) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          "Rejected candidates cannot be reserved.",
          { tier: "REJECTED" },
        );
      }

      const eligibleCandidate = matchResult.matches.find(
        (c) => c.id === freshItem.id,
      );
      if (!eligibleCandidate) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          "This inventory item does not satisfy the MA-1.2 eligibility rules for this request.",
        );
      }

      const remainingReservable = Math.max(
        0,
        freshItem.confirmedQuantity - freshItem.reservedQuantity,
      );
      if (remainingReservable < input.quantity) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          `Insufficient reservable stock. Requested ${input.quantity} pcs, remaining reservable ${remainingReservable} pcs.`,
          {
            requestedQuantity: input.quantity,
            remainingReservableQuantity: remainingReservable,
            reportedQuantity: freshItem.recordedQuantity,
            physicallyVerifiedQuantity: freshItem.physicallyVerifiedQuantity,
            reservedQuantity: freshItem.reservedQuantity,
          },
        );
      }

      // Atomic conditional stock increment inside the locked transaction.
      const updatedRows = await tx.$executeRaw`
        UPDATE "InventoryItem"
        SET "reservedQuantity" = "reservedQuantity" + ${input.quantity},
            "updatedAt" = ${now}
        WHERE "id" = ${freshItem.id}
          AND ("confirmedQuantity" - "reservedQuantity") >= ${input.quantity}
      `;
      if (updatedRows !== 1) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          "Insufficient reservable stock due to a concurrent reservation.",
        );
      }

      // Physical verification status is completely independent of T3
      // compatibility acknowledgement and holder-reported stock.
      const freshness = freshnessOf(
        {
          recordedAt: freshItem.recordedAt,
          lastVerifiedAt: freshItem.lastVerifiedAt,
        },
        now,
        DEFAULT_STALE_AFTER_DAYS,
      );
      const physicallyVerifiedAtReservation =
        freshItem.physicallyVerifiedQuantity !== null &&
        freshItem.lastVerifiedAt !== null &&
        !freshness.stale;
      const stockVerificationBasis = physicallyVerifiedAtReservation
        ? "PHYSICAL_VERIFICATION"
        : "HOLDER_REPORTED";

      const latestVerification = await tx.verificationRequest.findFirst({
        where: {
          requestId: request.id,
          holderId: freshItem.holderId,
          inventoryItemId: freshItem.id,
        },
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        select: { id: true },
      });

      const expiresAt = new Date(
        now.getTime() + DEFAULT_RESERVATION_HOLD_MINUTES * 60 * 1000,
      );

      const created = await tx.reservation.create({
        data: {
          reference: createReference("RSV"),
          requestId: request.id,
          engineerId: actor.id,
          holderId: freshItem.holderId,
          inventoryItemId: freshItem.id,
          verificationRequestId: latestVerification?.id ?? null,
          quantity: input.quantity,
          status: "ACTIVE",
          holdMinutes: DEFAULT_RESERVATION_HOLD_MINUTES,
          idempotencyKey: idempotencyKey ?? null,
          matchTier: eligibleCandidate.tier,
          t3Acknowledged: eligibleCandidate.tier === "T3",
          physicallyVerifiedAtReservation,
          stockVerificationBasis,
          notes: input.notes ?? null,
          expiresAt,
          createdAt: now,
        },
        include: reservationInclude,
      });

      if (
        request.status === "DRAFT" ||
        request.status === "SOURCING" ||
        request.status === "VERIFYING"
      ) {
        await tx.spareRequest.update({
          where: { id: request.id },
          data: { status: "RESERVED" },
        });
      }

      await tx.auditLog.create({
        data: {
          action: "reservation.created",
          entityType: "Reservation",
          entityId: created.id,
          actorId: actor.id,
          summary: `Reservation ${created.reference} held ${created.quantity} pcs of ${freshItem.designation} at holder ${lockedItem.holderCode} for ${DEFAULT_RESERVATION_HOLD_MINUTES} min.`,
          metadata: {
            reservationId: created.id,
            reference: created.reference,
            requestId: request.id,
            requestReference: request.reference,
            engineerId: actor.id,
            holderId: freshItem.holderId,
            holderCode: lockedItem.holderCode,
            inventoryItemId: freshItem.id,
            quantity: created.quantity,
            holdMinutes: DEFAULT_RESERVATION_HOLD_MINUTES,
            expiresAt: expiresAt.toISOString(),
            matchTier: eligibleCandidate.tier,
            t3Acknowledged: eligibleCandidate.tier === "T3",
            physicallyVerifiedAtReservation,
            stockVerificationBasis,
            reportedQuantity: freshItem.recordedQuantity,
            physicallyVerifiedQuantity: freshItem.physicallyVerifiedQuantity,
            reservedQuantityAfter: freshItem.reservedQuantity + created.quantity,
          },
        },
      });

      return { row: created, deduplicated: false };
    }, RESERVATION_TX_OPTIONS);

    return {
      reservation: serializeReservation(result.row, actor.role, now),
      deduplicated: result.deduplicated,
    };
  } catch (error) {
    if (error instanceof ReservationServiceError) throw error;
    if (idempotencyKey && isUniqueIdempotencyError(error)) {
      const existing = await db.reservation.findUnique({
        where: {
          engineerId_idempotencyKey: {
            engineerId: actor.id,
            idempotencyKey,
          },
        },
        include: reservationInclude,
      });
      if (existing) {
        assertIdempotencyPayloadMatch(existing, input);
        return {
          reservation: serializeReservation(existing, actor.role, now),
          deduplicated: true,
        };
      }
    }
    throw error;
  }
}

/**
 * Cancel an ACTIVE reservation and release its allocated stock exactly once.
 */
export async function cancelReservation(
  db: PrismaClient,
  params: {
    reservationId: string;
    actor: SessionUser;
    notes?: string;
    now?: Date;
  },
): Promise<SerializedReservation> {
  const now = params.now ?? new Date();
  const { actor } = params;

  if (actor.role !== "ENGINEER" && actor.role !== "ADMIN") {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "Only the owning engineer or an administrator can cancel a reservation.",
    );
  }

  const lookup = await db.reservation.findUnique({
    where: { id: params.reservationId },
    select: { id: true, inventoryItemId: true, engineerId: true },
  });
  if (!lookup) {
    throw new ReservationServiceError(404, "NOT_FOUND", "The reservation was not found.");
  }
  if (actor.role === "ENGINEER" && lookup.engineerId !== actor.id) {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "An engineer can only cancel their own reservations.",
    );
  }

  const outcome = await db.$transaction(async (tx) => {
    const lockedItem = await lockInventoryItemTx(tx, lookup.inventoryItemId);
    if (!lockedItem) {
      throw new ReservationServiceError(404, "NOT_FOUND", "The inventory item was not found.");
    }

    const lockedRows = await tx.$queryRaw<
      {
        id: string;
        reference: string;
        requestId: string;
        engineerId: string;
        holderId: string;
        inventoryItemId: string;
        quantity: number;
        status: ReservationStatus;
        expiresAt: Date;
        stockReleasedAt: Date | null;
      }[]
    >`
      SELECT "id", "reference", "requestId", "engineerId", "holderId", "inventoryItemId",
             "quantity", "status", "expiresAt", "stockReleasedAt"
      FROM "Reservation"
      WHERE "id" = ${lookup.id}
      FOR UPDATE
    `;
    const row = lockedRows[0];
    if (!row) {
      throw new ReservationServiceError(404, "NOT_FOUND", "The reservation was not found.");
    }

    if (actor.role === "ENGINEER" && row.engineerId !== actor.id) {
      throw new ReservationServiceError(
        403,
        "FORBIDDEN",
        "An engineer can only cancel their own reservations.",
      );
    }

    // If overdue, expire transactionally and commit so stock is released cleanly.
    if (row.status === "ACTIVE" && row.expiresAt.getTime() <= now.getTime()) {
      await expireOverdueReservationsForItemTx(tx, row.inventoryItemId, now);
      return { kind: "EXPIRED" as const };
    }

    if (row.status === "CANCELLED") {
      return { kind: "ALREADY_CANCELLED" as const };
    }
    if (row.status !== "ACTIVE") {
      return { kind: "NOT_ACTIVE" as const, status: row.status };
    }

    const updated = await tx.reservation.updateMany({
      where: {
        id: row.id,
        status: "ACTIVE",
        stockReleasedAt: null,
      },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        releasedAt: now,
        stockReleasedAt: now,
        cancelledById: actor.id,
        ...(params.notes ? { notes: params.notes } : {}),
      },
    });
    if (updated.count !== 1) {
      return { kind: "ALREADY_CANCELLED" as const };
    }

    await tx.$executeRaw`
      UPDATE "InventoryItem"
      SET "reservedQuantity" = GREATEST(0, "reservedQuantity" - ${row.quantity}),
          "updatedAt" = ${now}
      WHERE "id" = ${row.inventoryItemId}
    `;

    await refreshSpareRequestStatusTx(tx, row.requestId);

    await tx.auditLog.create({
      data: {
        action: "reservation.cancelled",
        entityType: "Reservation",
        entityId: row.id,
        actorId: actor.id,
        summary: `Reservation ${row.reference} cancelled by ${actor.name || actor.role.toLowerCase()}; ${row.quantity} pcs released.`,
        metadata: {
          reservationId: row.id,
          reference: row.reference,
          requestId: row.requestId,
          engineerId: row.engineerId,
          holderId: row.holderId,
          inventoryItemId: row.inventoryItemId,
          quantityReleased: row.quantity,
          cancelledAt: now.toISOString(),
          notes: params.notes ?? null,
        },
      },
    });

    const saved = await tx.reservation.findUniqueOrThrow({
      where: { id: row.id },
      include: reservationInclude,
    });
    return { kind: "CANCELLED" as const, saved };
  }, RESERVATION_TX_OPTIONS);

  if (outcome.kind === "EXPIRED") {
    throw new ReservationServiceError(
      409,
      "CONFLICT",
      "This reservation has already expired and its stock has been released.",
    );
  }
  if (outcome.kind === "ALREADY_CANCELLED") {
    throw new ReservationServiceError(
      409,
      "CONFLICT",
      "This reservation has already been cancelled.",
    );
  }
  if (outcome.kind === "NOT_ACTIVE") {
    throw new ReservationServiceError(
      409,
      "CONFLICT",
      `Only active reservations can be cancelled (current status: ${outcome.status}).`,
    );
  }

  return serializeReservation(outcome.saved, actor.role, now);
}

/**
 * Mark an ACTIVE reservation COMPLETED through an authorized workflow
 * (owning HOLDER, ADMIN, or COORDINATOR). Deducts the fulfilled quantity from
 * confirmed/reserved/reported stock consistently.
 */
export async function completeReservation(
  db: PrismaClient,
  params: {
    reservationId: string;
    actor: SessionUser;
    notes?: string;
    now?: Date;
  },
): Promise<SerializedReservation> {
  const now = params.now ?? new Date();
  const { actor } = params;

  if (
    actor.role !== "HOLDER" &&
    actor.role !== "ADMIN" &&
    actor.role !== "COORDINATOR"
  ) {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "Only the owning holder, coordinator, or administrator can complete a reservation.",
    );
  }
  if (actor.role === "HOLDER" && !actor.holderId) {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "This holder account has no linked holder organization.",
    );
  }

  const lookup = await db.reservation.findUnique({
    where: { id: params.reservationId },
    select: { id: true, inventoryItemId: true, holderId: true },
  });
  if (!lookup) {
    throw new ReservationServiceError(404, "NOT_FOUND", "The reservation was not found.");
  }
  if (actor.role === "HOLDER" && lookup.holderId !== actor.holderId) {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "A holder can only complete reservations for its own inventory.",
    );
  }

  const outcome = await db.$transaction(async (tx) => {
    const lockedItem = await lockInventoryItemTx(tx, lookup.inventoryItemId);
    if (!lockedItem) {
      throw new ReservationServiceError(404, "NOT_FOUND", "The inventory item was not found.");
    }

    const lockedRows = await tx.$queryRaw<
      {
        id: string;
        reference: string;
        requestId: string;
        engineerId: string;
        holderId: string;
        inventoryItemId: string;
        quantity: number;
        status: ReservationStatus;
        expiresAt: Date;
      }[]
    >`
      SELECT "id", "reference", "requestId", "engineerId", "holderId", "inventoryItemId",
             "quantity", "status", "expiresAt"
      FROM "Reservation"
      WHERE "id" = ${lookup.id}
      FOR UPDATE
    `;
    const row = lockedRows[0];
    if (!row) {
      throw new ReservationServiceError(404, "NOT_FOUND", "The reservation was not found.");
    }

    if (actor.role === "HOLDER" && row.holderId !== actor.holderId) {
      throw new ReservationServiceError(
        403,
        "FORBIDDEN",
        "A holder can only complete reservations for its own inventory.",
      );
    }

    if (row.status === "ACTIVE" && row.expiresAt.getTime() <= now.getTime()) {
      await expireOverdueReservationsForItemTx(tx, row.inventoryItemId, now);
      return { kind: "EXPIRED" as const };
    }

    if (row.status === "COMPLETED") {
      return { kind: "ALREADY_COMPLETED" as const };
    }
    if (row.status !== "ACTIVE") {
      return { kind: "NOT_ACTIVE" as const, status: row.status };
    }

    if (
      lockedItem.reservedQuantity < row.quantity ||
      lockedItem.confirmedQuantity < row.quantity
    ) {
      throw new ReservationServiceError(
        409,
        "CONFLICT",
        "Stock accounting mismatch prevents completing this reservation.",
      );
    }

    const updated = await tx.reservation.updateMany({
      where: { id: row.id, status: "ACTIVE" },
      data: {
        status: "COMPLETED",
        completedAt: now,
        completedById: actor.id,
        ...(params.notes ? { notes: params.notes } : {}),
      },
    });
    if (updated.count !== 1) {
      return { kind: "ALREADY_COMPLETED" as const };
    }

    // Consume fulfilled units from reservedQuantity and available/reported stock
    // so fulfilled items cannot be reserved a second time.
    const itemUpdated = await tx.$executeRaw`
      UPDATE "InventoryItem"
      SET "reservedQuantity" = "reservedQuantity" - ${row.quantity},
          "confirmedQuantity" = "confirmedQuantity" - ${row.quantity},
          "recordedQuantity" = GREATEST(0, "recordedQuantity" - ${row.quantity}),
          "physicallyVerifiedQuantity" = CASE
            WHEN "physicallyVerifiedQuantity" IS NULL THEN NULL
            ELSE GREATEST(0, "physicallyVerifiedQuantity" - ${row.quantity})
          END,
          "updatedAt" = ${now}
      WHERE "id" = ${row.inventoryItemId}
        AND "reservedQuantity" >= ${row.quantity}
        AND "confirmedQuantity" >= ${row.quantity}
    `;
    if (itemUpdated !== 1) {
      throw new ReservationServiceError(
        409,
        "CONFLICT",
        "Stock accounting changed concurrently while completing this reservation.",
      );
    }

    await refreshSpareRequestStatusTx(tx, row.requestId);

    await tx.auditLog.create({
      data: {
        action: "reservation.completed",
        entityType: "Reservation",
        entityId: row.id,
        actorId: actor.id,
        summary: `Reservation ${row.reference} completed by ${actor.email}; ${row.quantity} pcs fulfilled.`,
        metadata: {
          reservationId: row.id,
          reference: row.reference,
          requestId: row.requestId,
          engineerId: row.engineerId,
          holderId: row.holderId,
          inventoryItemId: row.inventoryItemId,
          quantityFulfilled: row.quantity,
          completedAt: now.toISOString(),
          notes: params.notes ?? null,
        },
      },
    });

    const saved = await tx.reservation.findUniqueOrThrow({
      where: { id: row.id },
      include: reservationInclude,
    });
    return { kind: "COMPLETED" as const, saved };
  }, RESERVATION_TX_OPTIONS);

  if (outcome.kind === "EXPIRED") {
    throw new ReservationServiceError(
      409,
      "CONFLICT",
      "This reservation has expired and cannot be completed.",
    );
  }
  if (outcome.kind === "ALREADY_COMPLETED") {
    throw new ReservationServiceError(
      409,
      "CONFLICT",
      "This reservation has already been completed.",
    );
  }
  if (outcome.kind === "NOT_ACTIVE") {
    throw new ReservationServiceError(
      409,
      "CONFLICT",
      `Only active reservations can be completed (current status: ${outcome.status}).`,
    );
  }

  return serializeReservation(outcome.saved, actor.role, now);
}

/**
 * List reservations visible to the authenticated user, expiring overdue holds first.
 */
export async function listReservations(
  db: PrismaClient,
  params: {
    actor: SessionUser;
    page?: number;
    pageSize?: number;
    status?: ReservationStatus;
    requestId?: string;
    inventoryItemId?: string;
    holderId?: string;
    engineerId?: string;
    now?: Date;
    skipExpiry?: boolean;
  },
) {
  const { actor } = params;
  const now = params.now ?? new Date();
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 25;
  const skipExpiry = params.skipExpiry === true;

  const filters: Prisma.ReservationWhereInput[] = [];

  if (actor.role === "ENGINEER") {
    if (params.engineerId && params.engineerId !== actor.id) {
      throw new ReservationServiceError(
        403,
        "FORBIDDEN",
        "An engineer can only view their own reservations.",
      );
    }
    filters.push({ engineerId: actor.id });
    if (!skipExpiry) {
      await expireOverdueReservations(db, { engineerId: actor.id }, now);
    }
  } else if (actor.role === "HOLDER") {
    if (!actor.holderId) {
      throw new ReservationServiceError(
        403,
        "FORBIDDEN",
        "This holder account has no linked holder organization.",
      );
    }
    if (params.holderId && params.holderId !== actor.holderId) {
      throw new ReservationServiceError(
        403,
        "FORBIDDEN",
        "A holder can only view reservations for its own inventory.",
      );
    }
    if (params.engineerId) {
      throw new ReservationServiceError(
        403,
        "FORBIDDEN",
        "A holder cannot filter reservations by another engineer.",
      );
    }
    filters.push({ holderId: actor.holderId });
    if (!skipExpiry) {
      await expireOverdueReservations(db, { holderId: actor.holderId }, now);
    }
  } else if (actor.role === "ADMIN" || actor.role === "COORDINATOR") {
    if (params.holderId) filters.push({ holderId: params.holderId });
    if (params.engineerId) filters.push({ engineerId: params.engineerId });
    if (!skipExpiry) {
      await expireOverdueReservations(
        db,
        {
          ...(params.holderId ? { holderId: params.holderId } : {}),
          ...(params.engineerId ? { engineerId: params.engineerId } : {}),
        },
        now,
      );
    }
  } else {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "Your role cannot access reservations.",
    );
  }

  if (params.status) filters.push({ status: params.status });
  if (params.requestId) filters.push({ requestId: params.requestId });
  if (params.inventoryItemId) {
    filters.push({ inventoryItemId: params.inventoryItemId });
  }

  const where: Prisma.ReservationWhereInput =
    filters.length > 0 ? { AND: filters } : {};

  const [total, rows] = await Promise.all([
    db.reservation.count({ where }),
    db.reservation.findMany({
      where,
      include: reservationInclude,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map((row) => serializeReservation(row, actor.role, now)),
    meta: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

/**
 * Fetch one reservation visible to the authenticated user.
 */
export async function getReservationById(
  db: PrismaClient,
  params: {
    reservationId: string;
    actor: SessionUser;
    now?: Date;
  },
): Promise<SerializedReservation> {
  const { actor } = params;
  const now = params.now ?? new Date();

  const initial = await db.reservation.findUnique({
    where: { id: params.reservationId },
    include: reservationInclude,
  });
  if (!initial) {
    throw new ReservationServiceError(404, "NOT_FOUND", "The reservation was not found.");
  }

  if (actor.role === "ENGINEER" && initial.engineerId !== actor.id) {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "An engineer can only view their own reservations.",
    );
  }
  if (actor.role === "HOLDER") {
    if (!actor.holderId || initial.holderId !== actor.holderId) {
      throw new ReservationServiceError(
        403,
        "FORBIDDEN",
        "A holder can only view reservations for its own inventory.",
      );
    }
  }
  if (
    actor.role !== "ENGINEER" &&
    actor.role !== "HOLDER" &&
    actor.role !== "ADMIN" &&
    actor.role !== "COORDINATOR"
  ) {
    throw new ReservationServiceError(
      403,
      "FORBIDDEN",
      "Your role cannot access reservations.",
    );
  }

  if (initial.status === "ACTIVE" && initial.expiresAt.getTime() <= now.getTime()) {
    await expireOverdueReservations(db, { id: initial.id }, now);
    const refreshed = await db.reservation.findUniqueOrThrow({
      where: { id: initial.id },
      include: reservationInclude,
    });
    return serializeReservation(refreshed, actor.role, now);
  }

  return serializeReservation(initial, actor.role, now);
}
