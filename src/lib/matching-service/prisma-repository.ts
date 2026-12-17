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

    async listInventoryForMatching(
      limit: number,
      request?: RequestRow,
    ): Promise<InventoryRow[]> {
      const orClauses: Record<string, unknown>[] = [];
      if (request?.normalizedDesignation) {
        const compact = request.normalizedDesignation.replace(/[^A-Z0-9]/g, "");
        const firstToken = request.normalizedDesignation.split(/[\s/-]+/)[0] ?? "";
        const digitTokens = compact.match(/\d{3,}/g) ?? [];

        orClauses.push({ normalizedDesignation: request.normalizedDesignation });
        if (firstToken.length >= 3) {
          orClauses.push({ normalizedDesignation: { startsWith: firstToken } });
        }
        if (compact.length >= 4) {
          orClauses.push({ normalizedDesignation: { startsWith: compact.slice(0, 4) } });
        }
        for (const digits of digitTokens) {
          orClauses.push({ normalizedDesignation: { contains: digits } });
        }
      }
      if (request && request.boreMm !== null && request.outerDiameterMm !== null) {
        orClauses.push({
          boreMm: request.boreMm,
          outerDiameterMm: request.outerDiameterMm,
          ...(request.widthMm !== null ? { widthMm: request.widthMm } : {}),
        });
      }

      const orderBy = [
        { lastVerifiedAt: { sort: "desc" as const, nulls: "last" as const } },
        { updatedAt: "desc" as const },
        { id: "asc" as const },
      ];
      const baseWhere = {
        holder: { active: true },
        designation: { not: "" },
      };

      const recentTake = Math.max(limit, 500);
      if (orClauses.length === 0) {
        return db.inventoryItem.findMany({
          where: baseWhere,
          select: inventorySelect,
          orderBy,
          take: recentTake,
        });
      }

      // Fetch indexed candidate matches first so valid stock beyond the recent-item
      // window is never dropped, while retaining recent active items so MA-1.2
      // rejected/unavailable counts stay complete.
      const [candidateRows, recentRows] = await Promise.all([
        db.inventoryItem.findMany({
          where: {
            ...baseWhere,
            OR: orClauses,
          },
          select: inventorySelect,
          orderBy,
          take: Math.max(limit * 5, 1000),
        }),
        db.inventoryItem.findMany({
          where: baseWhere,
          select: inventorySelect,
          orderBy,
          take: recentTake,
        }),
      ]);

      const merged = new Map<string, InventoryRow>();
      for (const row of candidateRows) merged.set(row.id, row);
      for (const row of recentRows) {
        if (!merged.has(row.id)) merged.set(row.id, row);
      }
      return Array.from(merged.values());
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
