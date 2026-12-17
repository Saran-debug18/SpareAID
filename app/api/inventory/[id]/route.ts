import { forbidden, requireSession } from "~/lib/auth";
import { DEFAULT_TX_OPTIONS, getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { inventorySelect, toInventoryResponse } from "~/lib/inventory-shared";
import { normalizeDesignation } from "~/lib/normalize";
import {
  expireOverdueReservations,
  expireOverdueReservationsForItemTx,
  ReservationServiceError,
} from "~/lib/reservations/service";
import { handleRouteError } from "~/lib/route-error";
import { idSchema } from "~/lib/validation/common";
import { inventoryUpdateSchema } from "~/lib/validation/inventory";

/**
 * /api/inventory/[id]
 *
 * GET   one inventory record
 * PATCH edit one inventory record
 *
 * Authorization:
 *   - HOLDER: read and edit only records of its own holder.
 *   - ADMIN:  read any record. Edits are not allowed here.
 *   - ENGINEER: 403 for every method.
 *
 * Server-side rules stay in force: non-negative quantities, reserved never
 * above confirmed (checked on the merged record), no stock change at an
 * inactive holder, and an audit row for every accepted change. The name of
 * the person who checked the stock is taken from the session, not the body.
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
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role !== "HOLDER" && user.role !== "ADMIN") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only holder and administrator accounts can read inventory records.",
      );
    }

    const params = await context.params;
    const parsedId = idSchema.safeParse(params.id);
    if (!parsedId.success) return validationFailure(parsedId.error);

    const db = getDb();
    let item = await db.inventoryItem.findUnique({
      where: { id: parsedId.data },
      select: inventorySelect,
    });

    if (!item) {
      return apiFailure(404, "NOT_FOUND", "The inventory record was not found.");
    }

    if (user.role === "HOLDER" && item.holderId !== user.holderId) {
      return forbidden("A holder can only read its own inventory.");
    }

    const exp = await expireOverdueReservations(db, { inventoryItemId: parsedId.data });
    if (exp.expiredCount > 0) {
      item = (await db.inventoryItem.findUnique({
        where: { id: parsedId.data },
        select: inventorySelect,
      })) ?? item;
    }

    return apiSuccess(toInventoryResponse(item, 90));
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role !== "HOLDER") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only the owning holder account can change stock records.",
      );
    }
    if (!user.holderId || !user.holder) {
      return apiFailure(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      );
    }

    const params = await context.params;
    const parsedId = idSchema.safeParse(params.id);
    if (!parsedId.success) return validationFailure(parsedId.error);

    const json = await readJsonBody(request, { maxBytes: 64 * 1024 });
    if (!json.ok) return json.response;

    const parsed = inventoryUpdateSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const input = parsed.data;
    const db = getDb();
    const now = new Date();
    const changed = Object.keys(input).sort();
    const verifying = input.lastVerifiedAt !== undefined;

    const updated = await db.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "InventoryItem" WHERE "id" = ${parsedId.data} FOR UPDATE
      `;
      await expireOverdueReservationsForItemTx(tx, parsedId.data, now);

      const current = await tx.inventoryItem.findUnique({
        where: { id: parsedId.data },
        select: {
          id: true,
          holderId: true,
          designation: true,
          manufacturer: true,
          condition: true,
          boreMm: true,
          outerDiameterMm: true,
          widthMm: true,
          manufacturerPartNumber: true,
          recordedQuantity: true,
          confirmedQuantity: true,
          physicallyVerifiedQuantity: true,
          reservedQuantity: true,
          lastVerifiedAt: true,
          holder: { select: { code: true, active: true } },
        },
      });

      if (!current) {
        throw new ReservationServiceError(
          404,
          "NOT_FOUND",
          "The inventory record was not found.",
        );
      }

      if (current.holderId !== user.holderId) {
        throw new ReservationServiceError(
          403,
          "FORBIDDEN",
          "A holder can only edit its own inventory.",
        );
      }

      if (!current.holder.active) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          "This holder is inactive. Reactivate the holder before changing stock.",
        );
      }

      const activeAgg = await tx.reservation.aggregate({
        where: { inventoryItemId: current.id, status: "ACTIVE" },
        _sum: { quantity: true },
      });
      const activeReservedSum = activeAgg._sum.quantity ?? 0;

      if (
        input.reservedQuantity !== undefined &&
        input.reservedQuantity !== activeReservedSum
      ) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          activeReservedSum > 0
            ? `Reserved quantity cannot be edited directly while active reservations (${activeReservedSum} pcs) exist.`
            : "Reserved quantity is managed automatically by reservations and cannot be changed manually.",
        );
      }

      if (activeReservedSum > 0) {
        const specChanged =
          (input.designation !== undefined &&
            normalizeDesignation(input.designation) !==
              normalizeDesignation(current.designation)) ||
          (input.manufacturer !== undefined &&
            input.manufacturer !== current.manufacturer) ||
          (input.condition !== undefined && input.condition !== current.condition) ||
          (input.boreMm !== undefined && input.boreMm !== current.boreMm) ||
          (input.outerDiameterMm !== undefined &&
            input.outerDiameterMm !== current.outerDiameterMm) ||
          (input.widthMm !== undefined && input.widthMm !== current.widthMm) ||
          (input.manufacturerPartNumber !== undefined &&
            input.manufacturerPartNumber !== current.manufacturerPartNumber);

        if (specChanged) {
          throw new ReservationServiceError(
            409,
            "CONFLICT",
            `Part designation, manufacturer, condition, and specifications cannot be modified while ${activeReservedSum} pcs are actively reserved.`,
          );
        }
      }

      const nextRecorded = input.recordedQuantity ?? current.recordedQuantity;
      if (activeReservedSum > 0 && nextRecorded < activeReservedSum) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          `Reported quantity cannot be lowered below active reservations (${activeReservedSum} pcs).`,
        );
      }

      const nextConfirmed = input.confirmedQuantity ?? current.confirmedQuantity;
      const nextReserved = input.reservedQuantity ?? current.reservedQuantity;

      if (nextReserved < activeReservedSum) {
        throw new ReservationServiceError(
          409,
          "CONFLICT",
          `Reserved quantity cannot be set below active reservations (${activeReservedSum} pcs).`,
        );
      }

      if (nextReserved > nextConfirmed) {
        throw new ReservationServiceError(
          422,
          "VALIDATION_ERROR",
          "The request contains invalid fields.",
          [
            {
              path: "reservedQuantity",
              message:
                "Reserved quantity cannot be more than confirmed quantity. Lower the reservation first.",
            },
          ],
        );
      }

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
            ? { recordedQuantity: input.recordedQuantity, recordedAt: now }
            : {}),
          ...(input.confirmedQuantity !== undefined
            ? {
                confirmedQuantity: input.confirmedQuantity,
                ...(verifying
                  ? {}
                  : {
                      physicallyVerifiedQuantity: null,
                      lastVerifiedAt: null,
                      lastVerifiedBy: null,
                    }),
              }
            : {}),
          ...(input.lastVerifiedAt !== undefined
            ? {
                lastVerifiedAt: input.lastVerifiedAt,
                lastVerifiedBy: user.name,
                physicallyVerifiedQuantity: nextConfirmed,
              }
            : {}),
        },
        select: inventorySelect,
      });

      await tx.auditLog.create({
        data: {
          action: "inventory.updated",
          entityType: "InventoryItem",
          entityId: item.id,
          actorId: user.id,
          summary: `Inventory item ${item.designation} updated for holder ${current.holder.code} (${changed.join(", ")}).`,
          metadata: {
            changed,
            before: {
              designation: current.designation,
              manufacturer: current.manufacturer,
              condition: current.condition,
              recordedQuantity: current.recordedQuantity,
              confirmedQuantity: current.confirmedQuantity,
              physicallyVerifiedQuantity: current.physicallyVerifiedQuantity,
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
              physicallyVerifiedQuantity: item.physicallyVerifiedQuantity,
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
            actorId: user.id,
            summary: `Physical check recorded for inventory item ${item.designation} at holder ${current.holder.code}.`,
            metadata: {
              lastVerifiedAt: item.lastVerifiedAt
                ? item.lastVerifiedAt.toISOString()
                : null,
              confirmedQuantity: item.confirmedQuantity,
              physicallyVerifiedQuantity: item.physicallyVerifiedQuantity,
            },
          },
        });
      }

      return item;
    }, DEFAULT_TX_OPTIONS);

    return apiSuccess(toInventoryResponse(updated, 90, now));
  } catch (error) {
    if (error instanceof ReservationServiceError) {
      return apiFailure(error.status, error.code, error.message, error.details);
    }
    return handleRouteError(error);
  }
}
