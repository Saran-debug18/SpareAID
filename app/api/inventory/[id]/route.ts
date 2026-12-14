import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { inventorySelect, toInventoryResponse } from "~/lib/inventory-shared";
import { normalizeDesignation } from "~/lib/normalize";
import { handleRouteError } from "~/lib/route-error";
import { idSchema } from "~/lib/validation/common";
import { inventoryUpdateSchema } from "~/lib/validation/inventory";

/**
 * /api/inventory/[id]
 *
 * GET   one inventory record
 * PATCH edit one inventory record
 *
 * Server-side rules:
 *   - quantities stay at zero or more (Zod and a database CHECK constraint);
 *   - reservedQuantity never exceeds confirmedQuantity, checked against the
 *     merged record because a patch can change only one side;
 *   - an inactive holder cannot add or confirm stock;
 *   - every accepted change writes an AuditLog row in the same transaction.
 *
 * SECURITY: there is no session, so any caller can edit any holder's stock.
 * Do not expose this route publicly.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validationFailure(error: {
  issues: { path: (string | number)[]; message: string }[];
}) {
  return apiFailure(
    422,
    "VALIDATION_ERROR",
    "The request contains invalid fields.",
    error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  );
}

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const params = await context.params;
    const parsedId = idSchema.safeParse(params.id);
    if (!parsedId.success) return validationFailure(parsedId.error);

    const db = getDb();
    const item = await db.inventoryItem.findUnique({
      where: { id: parsedId.data },
      select: inventorySelect,
    });

    if (!item) {
      return apiFailure(404, "NOT_FOUND", "The inventory record was not found.");
    }

    return apiSuccess(toInventoryResponse(item, 90));
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const params = await context.params;
    const parsedId = idSchema.safeParse(params.id);
    if (!parsedId.success) return validationFailure(parsedId.error);

    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const parsed = inventoryUpdateSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const input = parsed.data;
    const db = getDb();

    const current = await db.inventoryItem.findUnique({
      where: { id: parsedId.data },
      select: {
        id: true,
        holderId: true,
        designation: true,
        manufacturer: true,
        condition: true,
        recordedQuantity: true,
        confirmedQuantity: true,
        reservedQuantity: true,
        lastVerifiedAt: true,
        holder: { select: { code: true, active: true } },
      },
    });

    if (!current) {
      return apiFailure(404, "NOT_FOUND", "The inventory record was not found.");
    }

    if (!current.holder.active) {
      return apiFailure(
        409,
        "CONFLICT",
        "This holder is inactive. Reactivate the holder before changing stock.",
      );
    }

    const nextConfirmed = input.confirmedQuantity ?? current.confirmedQuantity;
    const nextReserved = input.reservedQuantity ?? current.reservedQuantity;

    if (nextReserved > nextConfirmed) {
      return apiFailure(422, "VALIDATION_ERROR", "The request contains invalid fields.", [
        {
          path: "reservedQuantity",
          message:
            "Reserved quantity cannot be more than confirmed quantity. Lower the reservation first.",
        },
      ]);
    }

    const changed = Object.keys(input).sort();
    const verifying = input.lastVerifiedAt !== undefined;

    const updated = await db.$transaction(async (tx) => {
      const item = await tx.inventoryItem.update({
        where: { id: current.id },
        data: {
          ...(input.designation !== undefined
            ? {
                designation: input.designation,
                normalizedDesignation: normalizeDesignation(input.designation),
              }
            : {}),
          ...(input.manufacturer !== undefined
            ? { manufacturer: input.manufacturer }
            : {}),
          ...(input.boreMm !== undefined ? { boreMm: input.boreMm } : {}),
          ...(input.outerDiameterMm !== undefined
            ? { outerDiameterMm: input.outerDiameterMm }
            : {}),
          ...(input.widthMm !== undefined ? { widthMm: input.widthMm } : {}),
          ...(input.manufacturerPartNumber !== undefined
            ? { manufacturerPartNumber: input.manufacturerPartNumber }
            : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.condition !== undefined ? { condition: input.condition } : {}),
          ...(input.binLocation !== undefined ? { binLocation: input.binLocation } : {}),
          ...(input.recordedQuantity !== undefined
            ? { recordedQuantity: input.recordedQuantity, recordedAt: new Date() }
            : {}),
          ...(input.confirmedQuantity !== undefined
            ? { confirmedQuantity: input.confirmedQuantity }
            : {}),
          ...(input.reservedQuantity !== undefined
            ? { reservedQuantity: input.reservedQuantity }
            : {}),
          ...(input.lastVerifiedAt !== undefined
            ? { lastVerifiedAt: input.lastVerifiedAt }
            : {}),
          ...(input.lastVerifiedBy !== undefined
            ? { lastVerifiedBy: input.lastVerifiedBy }
            : {}),
        },
        select: inventorySelect,
      });

      await tx.auditLog.create({
        data: {
          action: "inventory.updated",
          entityType: "InventoryItem",
          entityId: item.id,
          summary: `Inventory item ${item.designation} updated for holder ${current.holder.code} (${changed.join(", ")}).`,
          metadata: {
            changed,
            before: {
              designation: current.designation,
              manufacturer: current.manufacturer,
              condition: current.condition,
              recordedQuantity: current.recordedQuantity,
              confirmedQuantity: current.confirmedQuantity,
              reservedQuantity: current.reservedQuantity,
              lastVerifiedAt: current.lastVerifiedAt
                ? current.lastVerifiedAt.toISOString()
                : null,
            },
            after: {
              designation: item.designation,
              manufacturer: item.manufacturer,
              condition: item.condition,
              recordedQuantity: item.recordedQuantity,
              confirmedQuantity: item.confirmedQuantity,
              reservedQuantity: item.reservedQuantity,
              lastVerifiedAt: item.lastVerifiedAt
                ? item.lastVerifiedAt.toISOString()
                : null,
            },
          },
        },
      });

      if (verifying) {
        await tx.auditLog.create({
          data: {
            action: "inventory.verified",
            entityType: "InventoryItem",
            entityId: item.id,
            summary: `Physical check recorded for inventory item ${item.designation} at holder ${current.holder.code}.`,
            metadata: {
              lastVerifiedAt: item.lastVerifiedAt
                ? item.lastVerifiedAt.toISOString()
                : null,
              confirmedQuantity: item.confirmedQuantity,
            },
          },
        });
      }

      return item;
    });

    return apiSuccess(toInventoryResponse(updated, 90));
  } catch (error) {
    return handleRouteError(error);
  }
}
