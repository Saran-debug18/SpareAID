/** Client-safe shapes returned by /api/inventory and /api/holders. */

export type PartCondition = "NEW" | "USED" | "REFURBISHED";

export type HolderSummary = {
  id: string;
  code: string;
  name: string;
  area: string | null;
  city: string | null;
  country: string | null;
  active: boolean;
  createdAt?: string;
  _count?: { inventory: number };
};

export type InventoryFreshness = {
  lastVerifiedAt: string | null;
  ageDays: number;
  stale: boolean;
  confirmedAvailability: boolean;
  basis: string;
};

export type InventoryRecord = {
  id: string;
  holderId: string;
  designation: string;
  normalizedDesignation: string;
  manufacturer: string;
  boreMm: number | null;
  outerDiameterMm: number | null;
  widthMm: number | null;
  manufacturerPartNumber: string | null;
  description: string | null;
  condition: PartCondition;
  binLocation: string | null;
  recordedQuantity: number;
  reportedQuantity?: number;
  confirmedQuantity: number;
  physicallyVerifiedQuantity?: number | null;
  reservedQuantity: number;
  availableQuantity: number;
  remainingReservableQuantity?: number;
  recordedAt: string;
  lastVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  freshness: InventoryFreshness;
  holder: HolderSummary;
};

export const conditionLabel: Record<PartCondition, string> = {
  NEW: "New",
  USED: "Used",
  REFURBISHED: "Refurbished",
};

/** "25 × 52 × 15 mm", or "Not stated" for a dimension the holder left empty. */
export function dimensionLabel(record: {
  boreMm: number | null;
  outerDiameterMm: number | null;
  widthMm: number | null;
}): string {
  const parts = [record.boreMm, record.outerDiameterMm, record.widthMm];
  if (parts.every((value) => value === null)) return "Not stated";
  return `${parts.map((value) => (value === null ? "—" : String(value))).join(" × ")} mm`;
}

export function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
