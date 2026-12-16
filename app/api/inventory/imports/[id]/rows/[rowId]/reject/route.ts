import { getDb } from "~/lib/db";
import { IMPORT_MAX_JSON_BODY_BYTES } from "~/lib/import/config";
import { serializeImportRow } from "~/lib/import/dto";
import { importErrorResponse, requireImportHolder } from "~/lib/import/route-helpers";
import { rejectImportRow } from "~/lib/import/review-service";
import { apiFailure, apiSuccess, readJsonBody } from "~/lib/http";
import { idSchema } from "~/lib/validation/common";
import { importRejectSchema } from "~/lib/validation/import";

/**
 * POST /api/inventory/imports/[id]/rows/[rowId]/reject
 *
 * Reject one pending row with an optional reason. The row, raw data and
 * extraction stay available for inspection.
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

    const parsed = importRejectSchema.safeParse(json.body ?? {});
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

    const updated = await rejectImportRow(getDb(), {
      holderId: user.holderId,
      batchId: parsedBatchId.data,
      rowId: parsedRowId.data,
      actorId: user.id,
      reason: parsed.data.reason,
    });

    return apiSuccess(serializeImportRow(updated));
  } catch (error) {
    return importErrorResponse(error);
  }
}
