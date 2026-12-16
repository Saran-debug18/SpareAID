import type { Prisma } from "@prisma/client";
import { inventorySelect, type InventoryPayload } from "./inventory-shared.ts";
import { normalizeDesignation } from "./normalize.ts";
import type { InventoryCreateInput } from "./validation/inventory.ts";

/**
 * Shared inventory write service.
 *
 * Both POST /api/inventory and import approval call this function inside a
 * transaction. There is one set of storage rules and one `inventory.created`
 * audit shape for holder stock, whichever path created it.
 */

export class InventoryHolderNotFoundError extends Error {
  constructor() {
    super("The holder was not found.");
    this.name = "InventoryHolderNotFoundError";
  }
}

export class InventoryHolderInactiveError extends Error {
  constructor() {
    super("This holder is inactive. Reactivate the holder before changing stock.");
    this.name = "InventoryHolderInactiveError";
  }
}

export class InventoryDuplicateError extends Error {
  existingId: string;

  constructor(existingId: string) {
    super(
      "This holder already has an inventory record with the same designation, manufacturer and condition.",
    );
    this.name = "InventoryDuplicateError";
    this.existingId = existingId;
  }
}

export type InventorySource =
  | { type: "manual" }
  | {
      type: "import";
      batchId: string;
      rowId: string;
      provenance?: Record<string, string>;
      extra?: Record<string, unknown>;
    };

export async function createInventoryItem(
  tx: Prisma.TransactionClient,
  params: {
    holderId: string;
    actor: { id: string; name: string };
    input: InventoryCreateInput;
    source?: InventorySource;
  },
): Promise<InventoryPayload> {
  const holder = await tx.holder.findUnique({
    where: { id: params.holderId },
    select: { id: true, code: true, active: true },
  });
  if (!holder) throw new InventoryHolderNotFoundError();
  if (!holder.active) throw new InventoryHolderInactiveError();

  const input = params.input;
  const normalizedDesignation = normalizeDesignation(input.designation);

  const existing = await tx.inventoryItem.findUnique({
    where: {
      holderId_normalizedDesignation_manufacturer_condition: {
        holderId: holder.id,
        normalizedDesignation,
        manufacturer: input.manufacturer,
        condition: input.condition,
      },
    },
    select: { id: true },
  });
  if (existing) throw new InventoryDuplicateError(existing.id);

  const item = await tx.inventoryItem.create({
    data: {
      holderId: holder.id,
      designation: input.designation,
      normalizedDesignation,
      manufacturer: input.manufacturer,
      boreMm: input.boreMm ?? null,
      outerDiameterMm: input.outerDiameterMm ?? null,
      widthMm: input.widthMm ?? null,
      manufacturerPartNumber: input.manufacturerPartNumber,
      description: input.description,
      condition: input.condition,
      binLocation: input.binLocation,
      recordedQuantity: input.recordedQuantity,
      confirmedQuantity: input.confirmedQuantity,
      physicallyVerifiedQuantity: input.lastVerifiedAt ? input.confirmedQuantity : null,
      reservedQuantity: input.reservedQuantity,
      recordedAt: new Date(),
      lastVerifiedAt: input.lastVerifiedAt,
      lastVerifiedBy: input.lastVerifiedAt ? params.actor.name : null,
    },
    select: inventorySelect,
  });

  const source = params.source ?? { type: "manual" as const };
  await tx.auditLog.create({
    data: {
      action: "inventory.created",
      entityType: "InventoryItem",
      entityId: item.id,
      actorId: params.actor.id,
      summary:
        source.type === "import"
          ? `Inventory item ${item.designation} created for holder ${holder.code} from import row ${source.rowId}.`
          : `Inventory item ${item.designation} created for holder ${holder.code}.`,
      metadata: {
        holderId: holder.id,
        designation: item.designation,
        manufacturer: item.manufacturer,
        condition: item.condition,
        recordedQuantity: item.recordedQuantity,
        confirmedQuantity: item.confirmedQuantity,
        physicallyVerified: item.lastVerifiedAt !== null,
        source: source.type,
        ...(source.type === "import"
          ? {
              importBatchId: source.batchId,
              importRowId: source.rowId,
              attributeProvenance: source.provenance ?? {},
              ...(source.extra ?? {}),
            }
          : {}),
      },
    },
  });

  return item;
}
