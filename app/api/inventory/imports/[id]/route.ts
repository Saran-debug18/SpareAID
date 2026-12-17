import { getDb } from "~/lib/db";
import { serializeBatchDetail } from "~/lib/import/dto";
import { ImportApiError } from "~/lib/import/errors";
import { recoverStaleImportBatch } from "~/lib/import/processing-service";
import { importErrorResponse, requireImportHolder } from "~/lib/import/route-helpers";
import { apiSuccess } from "~/lib/http";
import { idSchema } from "~/lib/validation/common";

/**
 * /api/inventory/imports/[id]
 *
 * GET the batch status, parsed rows, extracted fields and review state.
 * Only the holder that owns the batch can read it.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const guard = await requireImportHolder();
    if (!guard.ok) return guard.response;
    const user = guard.user;

    const params = await context.params;
    const parsedId = idSchema.safeParse(params.id);
    if (!parsedId.success) {
      return importErrorResponse(
        new ImportApiError(422, "VALIDATION_ERROR", "The import batch id is invalid.", []),
      );
    }

    const db = getDb();
    const batch = await db.inventoryImportBatch.findUnique({
      where: { id: parsedId.data },
      include: {
        uploadedBy: { select: { id: true, name: true, email: true } },
        rows: {
          orderBy: { rowNumber: "asc" },
          include: { reviewer: { select: { id: true, name: true, email: true } } },
        },
      },
    });

    if (!batch) {
      return importErrorResponse(
        new ImportApiError(404, "NOT_FOUND", "The import batch was not found."),
      );
    }
    if (batch.holderId !== user.holderId) {
      return importErrorResponse(
        new ImportApiError(
          403,
          "FORBIDDEN",
          "A holder can only read its own import batches.",
        ),
      );
    }

    if (batch.status === "PROCESSING") {
      const recovered = await recoverStaleImportBatch(db, batch.id);
      if (recovered) {
        const refreshed = await db.inventoryImportBatch.findUnique({
          where: { id: parsedId.data },
          include: {
            uploadedBy: { select: { id: true, name: true, email: true } },
            rows: {
              orderBy: { rowNumber: "asc" },
              include: { reviewer: { select: { id: true, name: true, email: true } } },
            },
          },
        });
        if (refreshed) {
          return apiSuccess(serializeBatchDetail(refreshed, refreshed.rows));
        }
      }
    }

    return apiSuccess(serializeBatchDetail(batch, batch.rows));
  } catch (error) {
    return importErrorResponse(error);
  }
}
