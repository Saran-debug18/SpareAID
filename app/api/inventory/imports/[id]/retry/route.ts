import { after } from "next/server";
import type { Prisma } from "@prisma/client";
import { DEFAULT_TX_OPTIONS, getDb } from "~/lib/db";
import { getGroqConfig, GroqConfigError } from "~/lib/groq/config";
import { parseStoredExtractedData } from "~/lib/groq/schema";
import { apiFailure, apiSuccess, verifySameOriginCookieWrite } from "~/lib/http";
import { isImportBatchStale, serializeBatchSummary } from "~/lib/import/dto";
import { ImportApiError } from "~/lib/import/errors";
import { runImportProcessing } from "~/lib/import/processing-service";
import { importErrorResponse, requireImportHolder } from "~/lib/import/route-helpers";
import { idSchema } from "~/lib/validation/common";

/**
 * POST /api/inventory/imports/[id]/retry
 *
 * Resumes AI extraction for a FAILED or stale PROCESSING batch, skipping rows
 * whose extractedData is already persisted.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  try {
    const csrfError = verifySameOriginCookieWrite(request);
    if (csrfError) return csrfError;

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

    let groqModel: string;
    try {
      groqModel = getGroqConfig().model;
    } catch (error) {
      if (error instanceof GroqConfigError) {
        return apiFailure(503, "SERVICE_UNAVAILABLE", error.message);
      }
      throw error;
    }

    const db = getDb();
    const now = new Date();

    const batch = await db.inventoryImportBatch.findUnique({
      where: { id: parsedId.data },
      include: {
        uploadedBy: { select: { id: true, name: true, email: true } },
        rows: {
          orderBy: { rowNumber: "asc" },
          select: {
            id: true,
            reviewStatus: true,
            validationStatus: true,
            extractedData: true,
          },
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
          "A holder can only retry its own import batches.",
        ),
      );
    }

    const retryable = batch.status === "FAILED" || isImportBatchStale(batch, now);
    if (!retryable) {
      return apiFailure(
        409,
        "CONFLICT",
        batch.status === "PROCESSING"
          ? "This import batch is still actively processing."
          : `Import batch in status ${batch.status} does not need retry.`,
      );
    }

    const pendingRowIds = batch.rows
      .filter((row) => parseStoredExtractedData(row.extractedData) === null)
      .map((row) => row.id);
    const completedCount = batch.rows.length - pendingRowIds.length;

    const updated = await db.$transaction(async (tx) => {
      if (pendingRowIds.length > 0) {
        await tx.inventoryImportRow.updateMany({
          where: { id: { in: pendingRowIds }, reviewStatus: "PENDING" },
          data: {
            validationStatus: "PENDING",
            validationErrors: [] as unknown as Prisma.InputJsonValue,
          },
        });
      }

      const nextBatch = await tx.inventoryImportBatch.update({
        where: { id: batch.id },
        data: {
          status: "PROCESSING",
          errorMessage: null,
          groqModel,
          processedRows: completedCount,
          processingStartedAt: now,
          heartbeatAt: now,
          completedAt: null,
        },
        include: {
          uploadedBy: { select: { id: true, name: true, email: true } },
          rows: { select: { reviewStatus: true, validationStatus: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          action: "inventory.import.retried",
          entityType: "InventoryImportBatch",
          entityId: batch.id,
          actorId: user.id,
          summary: `Retried extraction for ${batch.originalFilename} (${pendingRowIds.length} remaining row${pendingRowIds.length === 1 ? "" : "s"}).`,
          metadata: {
            holderId: user.holderId,
            previousStatus: batch.status,
            alreadyExtracted: completedCount,
            remainingRows: pendingRowIds.length,
            groqModel,
          },
        },
      });

      return nextBatch;
    }, DEFAULT_TX_OPTIONS);

    after(() => runImportProcessing(batch.id));

    return apiSuccess(serializeBatchSummary(updated, updated.rows), { status: 202 });
  } catch (error) {
    return importErrorResponse(error);
  }
}
