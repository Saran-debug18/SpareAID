import type { PartCondition, Prisma, PrismaClient } from "@prisma/client";
import type { SessionUser } from "../auth-profile.ts";
import { inventorySelect, toInventoryResponse } from "../inventory-shared.ts";
import { expireOverdueReservations } from "../reservations/service.ts";

/**
 * Shared role-scoped inventory & public holder read queries.
 *
 * Used by both API route handlers and Server Component pages so page renders
 * never traverse an internal self-HTTP loopback + duplicate auth round-trip.
 */

export class ScopedAccessError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ScopedAccessError";
    this.status = status;
    this.code = code;
  }
}

export type ScopedInventoryParams = {
  page?: number;
  pageSize?: number;
  holderId?: string;
  holderCode?: string;
  designation?: string;
  search?: string;
  condition?: PartCondition;
  needsCheck?: "true" | "false" | string;
  staleAfterDays?: number;
};

export async function listScopedInventory(
  db: PrismaClient,
  user: SessionUser,
  params: ScopedInventoryParams = {},
) {
  if (user.role !== "HOLDER" && user.role !== "ADMIN") {
    throw new ScopedAccessError(
      403,
      "FORBIDDEN",
      "Only holder and administrator accounts can list inventory records.",
    );
  }

  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 25;
  const staleAfterDays = params.staleAfterDays ?? 90;
  const filters: Prisma.InventoryItemWhereInput[] = [];

  if (user.role === "HOLDER") {
    if (!user.holderId || !user.holder) {
      throw new ScopedAccessError(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      );
    }
    if (params.holderId && params.holderId !== user.holderId) {
      throw new ScopedAccessError(
        403,
        "FORBIDDEN",
        "A holder can only read its own inventory.",
      );
    }
    if (
      params.holderCode &&
      params.holderCode.toUpperCase() !== user.holder.code.toUpperCase()
    ) {
      throw new ScopedAccessError(
        403,
        "FORBIDDEN",
        "A holder can only read its own inventory.",
      );
    }
    filters.push({ holderId: user.holderId });
  } else {
    if (params.holderId) filters.push({ holderId: params.holderId });
    if (params.holderCode) filters.push({ holder: { code: params.holderCode } });
  }

  if (params.condition) filters.push({ condition: params.condition });
  if (params.designation) {
    filters.push({
      designation: { contains: params.designation, mode: "insensitive" },
    });
  }
  if (params.search) {
    filters.push({
      OR: [
        { designation: { contains: params.search, mode: "insensitive" } },
        { manufacturer: { contains: params.search, mode: "insensitive" } },
        { manufacturerPartNumber: { contains: params.search, mode: "insensitive" } },
        { holder: { code: { contains: params.search, mode: "insensitive" } } },
      ],
    });
  }
  if (params.needsCheck === "true") {
    const cutoff = new Date(Date.now() - staleAfterDays * 24 * 60 * 60 * 1000);
    filters.push({
      OR: [{ lastVerifiedAt: null }, { lastVerifiedAt: { lt: cutoff } }],
    });
  }

  const where: Prisma.InventoryItemWhereInput =
    filters.length > 0 ? { AND: filters } : {};

  await expireOverdueReservations(
    db,
    user.role === "HOLDER" && user.holderId ? { holderId: user.holderId } : {},
  );

  const [total, rawItems] = await Promise.all([
    db.inventoryItem.count({ where }),
    db.inventoryItem.findMany({
      where,
      select: inventorySelect,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const now = new Date();
  const items = rawItems.map((item) => {
    const mapped = toInventoryResponse(item, staleAfterDays, now);
    return {
      ...mapped,
      recordedAt: item.recordedAt.toISOString(),
      lastVerifiedAt: item.lastVerifiedAt ? item.lastVerifiedAt.toISOString() : null,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  });

  return {
    items,
    meta: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      staleAfterDays,
    },
  };
}

export const publicHolderSelect = {
  id: true,
  code: true,
  name: true,
  area: true,
  city: true,
  country: true,
  active: true,
  createdAt: true,
  _count: { select: { inventory: true } },
} as const;

export async function listPublicHolders(db: PrismaClient, user: SessionUser) {
  if (user.role === "ADMIN") {
    const holders = await db.holder.findMany({
      select: publicHolderSelect,
      orderBy: [{ active: "desc" }, { code: "asc" }],
      take: 300,
    });
    return holders.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() }));
  }

  if (user.role === "HOLDER") {
    if (!user.holderId) {
      throw new ScopedAccessError(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      );
    }
    const holders = await db.holder.findMany({
      where: { id: user.holderId },
      select: publicHolderSelect,
      take: 1,
    });
    return holders.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() }));
  }

  throw new ScopedAccessError(
    403,
    "FORBIDDEN",
    "Only holder and administrator accounts can list holders.",
  );
}
