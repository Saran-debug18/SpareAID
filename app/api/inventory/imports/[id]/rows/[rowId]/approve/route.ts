import { getDb } from "~/lib/db";
import { IMPORT_MAX_JSON_BODY_BYTES } from "~/lib/import/config";
import { serializeImportRow } from "~/lib/import/dto";
import { importErrorResponse, requireImportHolder } from "~/lib/import/route-helpers";
import { approveImportRow } from "~/lib/import/review-service";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { toInventoryResponse } from "~/lib/inventory-shared";
import { idSchema } from "~/lib/validation/common";
import { importApproveSchema } from "~/lib/validation/import";

/**
 * POST /api/inventory/imports/[id]/rows/[rowId]/approve
 *
 * Approve one pending row. A valid row becomes an InventoryItem through the
 * shared inventory service in one transaction. Inferred values need an explicit
 * confirmInferred: true after a holder has checked them.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; rowId: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const guard = await requireImportHolder();
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const params = await context.params;
    const parsedBatchId = idSchema.safeParse(params.id);
    const parsedRowId = idSchema.safeParse(params.rowId);
    if (!parsedBatchId.success || !parsedRowId.success) {
      return apiFailure(
        422,
        "VALIDATION_ERROR",
        "The import batch id or row id is invalid.",
      );
    }

    const json = await readJsonBody(request, { maxBytes: IMPORT_MAX_JSON_BODY_BYTES });
    if (!json.ok) return json.response;

    const parsed = importApproveSchema.safeParse(json.body ?? {});
    if (!parsed.success) {
      return apiFailure(
        422,
        "VALIDATION_ERROR",
        "The request contains invalid fields.",
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      );
    }

    const result = await approveImportRow(getDb(), {
      holderId: user.holderId,
      batchId: parsedBatchId.data,
      rowId: parsedRowId.data,
      actor: { id: user.id, name: user.name },
      confirmInferred: parsed.data.confirmInferred,
    });

    return apiSuccess({
      row: serializeImportRow(result.row),
      inventoryItem: toInventoryResponse(result.item, 90),
    });
  } catch (error) {
    return importErrorResponse(error);
  }
}
