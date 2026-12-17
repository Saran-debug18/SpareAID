import { forbidden, requireSession } from "~/lib/auth";
import { DEFAULT_TX_OPTIONS, getDb } from "~/lib/db";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { toInventoryResponse } from "~/lib/inventory-shared";
import { listScopedInventory, ScopedAccessError } from "~/lib/inventory/queries";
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

    const db = getDb();
    const result = await listScopedInventory(db, user, parsed.data);
    return apiSuccess(result.items, { meta: result.meta });
  } catch (error) {
    if (error instanceof ScopedAccessError) {
      return apiFailure(
        error.status,
        error.code as "FORBIDDEN",
        error.message,
      );
    }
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
    }, DEFAULT_TX_OPTIONS);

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
