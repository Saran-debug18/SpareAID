import { Prisma } from "@prisma/client";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { handleRouteError } from "~/lib/route-error";
import {
  inventoryCreateSchema,
  inventoryQuerySchema,
} from "~/lib/validation/inventory";

/**
 * /api/inventory
 *
 * GET  list inventory records
 * POST create one inventory record
 *
 * SECURITY: these routes are not production-ready. There is no authentication
 * or authorization, so any caller can read all holders' stock and claim any
 * holder by id or code. Add a session, a holder scope and a rate limit before
 * this handles real data.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const inventorySelect = {
  id: true,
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
  reservedQuantity: true,
  recordedAt: true,
  lastVerifiedAt: true,
  lastVerifiedBy: true,
  createdAt: true,
  updatedAt: true,
  holder: {
    select: { id: true, code: true, name: true, area: true, city: true, country: true },
  },
} satisfies Prisma.InventoryItemSelect;

type InventoryPayload = Prisma.InventoryItemGetPayload<{
  select: typeof inventorySelect;
}>;

function toResponse(item: InventoryPayload) {
  return {
    ...item,
    availableQuantity: item.confirmedQuantity - item.reservedQuantity,
  };
}

function validationFailure(error: { issues: { path: (string | number)[]; message: string }[] }) {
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

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const parsed = inventoryQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );

    if (!parsed.success) return validationFailure(parsed.error);

    const { page, pageSize, holderId, holderCode, designation, needsCheck, staleAfterDays } =
      parsed.data;

    const filters: Prisma.InventoryItemWhereInput[] = [];

    if (holderId) filters.push({ holderId });
    if (holderCode) filters.push({ holder: { code: holderCode } });
    if (designation) {
      filters.push({
        designation: { contains: designation, mode: "insensitive" },
      });
    }
    if (needsCheck === "true") {
      const cutoff = new Date(Date.now() - staleAfterDays * 24 * 60 * 60 * 1000);
      filters.push({
        OR: [{ lastVerifiedAt: null }, { lastVerifiedAt: { lt: cutoff } }],
      });
    }

    const where: Prisma.InventoryItemWhereInput =
      filters.length > 0 ? { AND: filters } : {};

    const db = getDb();
    const [total, items] = await db.$transaction([
      db.inventoryItem.count({ where }),
      db.inventoryItem.findMany({
        where,
        select: inventorySelect,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return apiSuccess(items.map(toResponse), {
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        staleAfterDays,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    const parsed = inventoryCreateSchema.safeParse(json.body);
    if (!parsed.success) return validationFailure(parsed.error);

    const input = parsed.data;
    const db = getDb();

    const holder = await db.holder.findFirst({
      where: {
        OR: [
          ...(input.holderId ? [{ id: input.holderId }] : []),
          ...(input.holderCode ? [{ code: input.holderCode }] : []),
        ],
      },
      select: { id: true, code: true, active: true },
    });

    if (!holder) {
      return apiFailure(
        404,
        "NOT_FOUND",
        "Holder not found. Register the holder before adding inventory.",
      );
    }

    if (!holder.active) {
      return apiFailure(
        409,
        "CONFLICT",
        "This holder is inactive. Reactivate the holder before adding inventory.",
      );
    }

    const created = await db.$transaction(async (tx) => {
      const item = await tx.inventoryItem.create({
        data: {
          holderId: holder.id,
          designation: input.designation,
          normalizedDesignation: input.designation,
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
          reservedQuantity: input.reservedQuantity,
          recordedAt: new Date(),
          lastVerifiedAt: input.lastVerifiedAt,
          lastVerifiedBy: input.lastVerifiedBy,
        },
        select: inventorySelect,
      });

      await tx.auditLog.create({
        data: {
          action: "inventory.created",
          entityType: "InventoryItem",
          entityId: item.id,
          summary: `Inventory item ${item.designation} created for holder ${holder.code}.`,
          metadata: {
            holderId: holder.id,
            designation: item.designation,
            manufacturer: item.manufacturer,
            condition: item.condition,
            recordedQuantity: item.recordedQuantity,
            confirmedQuantity: item.confirmedQuantity,
          },
        },
      });

      return item;
    });

    return apiSuccess(toResponse(created), { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
