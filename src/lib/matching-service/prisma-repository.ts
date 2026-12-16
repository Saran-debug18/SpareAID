import type { PrismaClient } from "@prisma/client";
import type {
  AcknowledgementRecord,
  InventoryRow,
  MatchRepository,
  RequestRow,
  StoredAcknowledgement,
} from "./repository.ts";

/**
 * Prisma implementation of the match repository.
 *
 * The select shapes are the privacy boundary: holder contact details,
 * coordinates and bin locations are never fetched, so they cannot leak into a
 * match response.
 */

export const matchRequestSelect = {
  id: true,
  reference: true,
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
} as const;

const requestSelect = matchRequestSelect;

const inventorySelect = {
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
} as const;

export function createPrismaMatchRepository(db: PrismaClient): MatchRepository {
  return {
    async findRequest(id: string): Promise<RequestRow | null> {
      return db.spareRequest.findUnique({
        where: { id },
        select: requestSelect,
      });
    },

    async listInventoryForMatching(limit: number): Promise<InventoryRow[]> {
      return db.inventoryItem.findMany({
        where: {
          holder: { active: true },
          designation: { not: "" },
        },
        select: inventorySelect,
        orderBy: [
          { lastVerifiedAt: { sort: "desc", nulls: "last" } },
          { updatedAt: "desc" },
          { id: "asc" },
        ],
        take: limit,
      });
    },

    async countInactiveHolderInventory(): Promise<number> {
      return db.inventoryItem.count({ where: { holder: { active: false } } });
    },

    async findAcknowledgement(
      requestId: string,
    ): Promise<StoredAcknowledgement | null> {
      const row = await db.auditLog.findFirst({
        where: {
          action: "request.matches.acknowledged",
          entityId: requestId,
        },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, metadata: true },
      });
      if (!row) return null;

      const metadata = (row.metadata ?? {}) as Record<string, unknown>;
      const acknowledgedBy = metadata.acknowledgedBy;
      if (typeof acknowledgedBy !== "string" || acknowledgedBy.length === 0) {
        return null;
      }

      return {
        acknowledgedBy,
        note: typeof metadata.note === "string" ? metadata.note : null,
        acknowledgedAt: row.createdAt,
      };
    },

    async listVerificationsForRequest(requestId: string) {
      return db.verificationRequest.findMany({
        where: { requestId },
        select: {
          id: true,
          reference: true,
          holderId: true,
          inventoryItemId: true,
          status: true,
          requestedQuantity: true,
          confirmedDesignation: true,
          confirmedQuantity: true,
          confirmedCondition: true,
          responseNote: true,
          responseSource: true,
          requestedAt: true,
          respondedAt: true,
          expiresAt: true,
          notificationStatus: true,
          notificationAttempts: true,
        },
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
      });
    },

    async recordAcknowledgement(record: AcknowledgementRecord): Promise<void> {
      await db.auditLog.create({
        data: {
          action: "request.matches.acknowledged",
          entityType: "SpareRequest",
          entityId: record.requestId,
          actorId: record.acknowledgedByUserId ?? null,
          summary: `Engineer ${record.acknowledgedBy} acknowledged ${record.candidateCount} T3 alternative${
            record.candidateCount === 1 ? "" : "s"
          } for request ${record.requestReference}.`,
          metadata: {
            acknowledgedBy: record.acknowledgedBy,
            acknowledgedByUserId: record.acknowledgedByUserId ?? null,
            note: record.note,
            inventoryItemIds: record.tiers,
          },
        },
      });
    },
  };
}
