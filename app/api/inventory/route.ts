import { Prisma } from "@prisma/client";
import { forbidden, requireSession } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { inventorySelect, toInventoryResponse } from "~/lib/inventory-shared";
import { expireOverdueReservations } from "~/lib/reservations/service";
import {
  createInventoryItem,
  InventoryDuplicateError,
  InventoryHolderInactiveError,
} from "~/lib/inventory-service";
import { handleRouteError } from "~/lib/route-error";
import { inventoryCreateSchema, inventoryQuerySchema } from "~/lib/validation/inventory";

/**
 * /api/inventory
 *
 * GET  list inventory records
 * POST create one inventory record for the caller's own holder
 *
 * Authorization:
 *   - HOLDER: read and create only its own holder's stock. A holderId or
 *     holderCode for another holder is rejected with 403.
 *   - ADMIN:  read all stock. Writes are not allowed here.
 *   - ENGINEER: 403. Engineers discover stock through request matching.
 *   - No valid session: 401.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role !== "HOLDER" && user.role !== "ADMIN") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only holder and administrator accounts can list inventory records.",
      );
    }

    const url = new URL(request.url);
    const parsed = inventoryQuerySchema.safeParse(
      Object.fromEntries(url.searchParams),
    );

    if (!parsed.success) return validationFailure(parsed.error);

    const {
      page,
      pageSize,
      holderId,
      holderCode,
      designation,
      search,
      condition,
      needsCheck,
      staleAfterDays,
    } = parsed.data;

    const filters: Prisma.InventoryItemWhereInput[] = [];

    if (user.role === "HOLDER") {
      if (!user.holderId || !user.holder) {
        return apiFailure(
          403,
          "FORBIDDEN",
          "This holder account has no holder linked. Ask an administrator to link it.",
        );
      }
      if (holderId && holderId !== user.holderId) {
        return forbidden("A holder can only read its own inventory.");
      }
      if (
        holderCode &&
        holderCode.toUpperCase() !== user.holder.code.toUpperCase()
      ) {
        return forbidden("A holder can only read its own inventory.");
      }
      filters.push({ holderId: user.holderId });
    } else {
      if (holderId) filters.push({ holderId });
      if (holderCode) filters.push({ holder: { code: holderCode } });
    }

    if (condition) filters.push({ condition });
    if (designation) {
      filters.push({
        designation: { contains: designation, mode: "insensitive" },
      });
    }
    if (search) {
      filters.push({
        OR: [
          { designation: { contains: search, mode: "insensitive" } },
          { manufacturer: { contains: search, mode: "insensitive" } },
          { manufacturerPartNumber: { contains: search, mode: "insensitive" } },
          { holder: { code: { contains: search, mode: "insensitive" } } },
        ],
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
    await expireOverdueReservations(
      db,
      user.role === "HOLDER" && user.holderId
        ? { holderId: user.holderId }
        : {},
    );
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

    const now = new Date();
    return apiSuccess(
      items.map((item) => toInventoryResponse(item, staleAfterDays, now)),
      {
        meta: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
          staleAfterDays,
        },
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const user = auth.user;

    if (user.role !== "HOLDER") {
      return apiFailure(
        403,
        "FORBIDDEN",
        "Only a holder account can add stock, and only for its own holder.",
      );
    }
    if (!user.holderId || !user.holder) {
      return apiFailure(
        403,
        "FORBIDDEN",
        "This holder account has no holder linked. Ask an administrator to link it.",
      );
    }

    const json = await readJsonBody(request);
    if (!json.ok) return json.response;

    if (typeof json.body !== "object" || json.body === null || Array.isArray(json.body)) {
      return validationFailure({
        issues: [{ path: [], message: "Send a JSON object." }],
      });
    }

    const raw = { ...(json.body as Record<string, unknown>) };
    const suppliedHolderId = typeof raw.holderId === "string" ? raw.holderId.trim() : undefined;
    const suppliedHolderCode = typeof raw.holderCode === "string" ? raw.holderCode.trim() : undefined;

    if (suppliedHolderId && suppliedHolderId !== user.holderId) {
      return forbidden("A holder can only add stock to its own holder.");
    }
    if (
      suppliedHolderCode &&
      suppliedHolderCode.toUpperCase() !== user.holder.code.toUpperCase()
    ) {
      return forbidden("A holder can only add stock to its own holder.");
    }

    // The holder always comes from the session, never from the request body.
    raw.holderId = user.holderId;
    delete raw.holderCode;

    const parsed = inventoryCreateSchema.safeParse(raw);
    if (!parsed.success) return validationFailure(parsed.error);

    const input = parsed.data;
    const db = getDb();
    const holder = user.holder;

    if (!holder.active) {
      return apiFailure(
        409,
        "CONFLICT",
        "This holder is inactive. Reactivate the holder before adding inventory.",
      );
    }

    const created = await db.$transaction(async (tx) => {
      return createInventoryItem(tx, {
        holderId: holder.id,
        actor: { id: user.id, name: user.name },
        input,
        source: { type: "manual" },
      });
    });

    return apiSuccess(toInventoryResponse(created, 90), { status: 201 });
  } catch (error) {
    if (error instanceof InventoryDuplicateError) {
      return apiFailure(409, "CONFLICT", error.message);
    }
    if (error instanceof InventoryHolderInactiveError) {
      return apiFailure(409, "CONFLICT", error.message);
    }
    return handleRouteError(error);
  }
}
