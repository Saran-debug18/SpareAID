import type { Prisma } from "@prisma/client";

/**
 * Shared inventory read shape and response mapping.
 *
 * The select is also the privacy boundary: holder contact details, coordinates
 * and the name of the person who checked the stock are never fetched here, so
 * they cannot appear in an inventory response.
 */

export const inventorySelect = {
  id: true,
  holderId: true,
  designation: true,
  normalizedDesignation: true,
  manufacturer: true,
  boreMm: true,
  outerDiameterMm: true,
  widthMm: true,
  manufacturerPartNumber: true,
  description: true,
  condition: true,
  binLocation: true,
  recordedQuantity: true,
  confirmedQuantity: true,
  physicallyVerifiedQuantity: true,
  reservedQuantity: true,
  recordedAt: true,
  lastVerifiedAt: true,
  createdAt: true,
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
} satisfies Prisma.InventoryItemSelect;

export type InventoryPayload = Prisma.InventoryItemGetPayload<{
  select: typeof inventorySelect;
}>;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Freshness. The same rule the matching service uses: a record is stale when no
 * person has checked it, or when the last check is older than the limit. A
 * stale record is shown, but it is not physically confirmed availability.
 */
export function freshnessOf(
  record: { recordedAt: Date; lastVerifiedAt: Date | null },
  now: Date,
  staleAfterDays: number,
) {
  const basisDate = record.lastVerifiedAt ?? record.recordedAt;
  const ageDays = Math.max(
    0,
    Math.floor((now.getTime() - basisDate.getTime()) / DAY_MS),
  );
  const stale = record.lastVerifiedAt === null || ageDays > staleAfterDays;

  return {
    lastVerifiedAt: record.lastVerifiedAt ? record.lastVerifiedAt.toISOString() : null,
    ageDays,
    stale,
    confirmedAvailability: !stale,
    basis: record.lastVerifiedAt ? "last physical check" : "recorded quantity only",
  };
}

export function toInventoryResponse(
  item: InventoryPayload,
  staleAfterDays: number,
  now: Date = new Date(),
) {
  const remainingReservableQuantity = Math.max(
    0,
    item.confirmedQuantity - item.reservedQuantity,
  );
  return {
    ...item,
    reportedQuantity: item.recordedQuantity,
    availableQuantity: remainingReservableQuantity,
    remainingReservableQuantity,
    freshness: freshnessOf(item, now, staleAfterDays),
  };
}

export type InventoryResponse = ReturnType<typeof toInventoryResponse>;
