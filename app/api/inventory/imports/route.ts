import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { requireImportHolder, importErrorResponse } from "~/lib/import/route-helpers";
import { getImportLimits, IMPORT_MAX_MULTIPART_OVERHEAD_BYTES } from "~/lib/import/config";
import { serializeBatchSummary } from "~/lib/import/dto";
import {
  parseSpreadsheet,
  validateImportFileMeta,
  type ParsedImportFile,
} from "~/lib/import/parse-spreadsheet";
import { runImportProcessing } from "~/lib/import/processing-service";
import { getDb } from "~/lib/db";
import { getGroqConfig, GroqConfigError } from "~/lib/groq/config";
import { apiFailure, apiSuccess } from "~/lib/http";

/**
 * /api/inventory/imports
 *
 * GET  list the signed-in holder's import history
 * POST upload one .xlsx or .csv file for the signed-in holder
 *
 * The holder always comes from the session. Any holderId or holderCode sent in
 * the form is ignored. Parsing happens before the response; AI extraction runs
 * in the background and the client polls GET /api/inventory/imports/[id].
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uploaderSelect = {
  select: { id: true, name: true, email: true },
} as const;

const rowStatusSelect = {
  select: { reviewStatus: true, validationStatus: true },
} as const;

export async function GET() {
  try {
    const guard = await requireImportHolder();
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const db = getDb();

    const [total, batches] = await db.$transaction([
      db.inventoryImportBatch.count({ where: { holderId: user.holderId } }),
      db.inventoryImportBatch.findMany({
        where: { holderId: user.holderId },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 50,
        include: { uploadedBy: uploaderSelect, rows: rowStatusSelect },
      }),
    ]);

    return apiSuccess(
      batches.map((batch) => serializeBatchSummary(batch, batch.rows)),
      { meta: { total } },
    );
  } catch (error) {
    return importErrorResponse(error);
  }
}

function validationFailure(message: string) {
  return apiFailure(422, "VALIDATION_ERROR", message);
}

export async function POST(request: Request) {
  try {
    const guard = await requireImportHolder();
    if (!guard.ok) return guard.response;
    const user = guard.user;
    const limits = getImportLimits();

    if (!user.holder.active) {
      return apiFailure(
        409,
        "CONFLICT",
        "This holder is inactive. Reactivate the holder before importing inventory.",
      );
    }

    // Reject an oversized request before reading the multipart body.
    const declaredLength = Number(request.headers.get("content-length"));
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > limits.maxBytes + IMPORT_MAX_MULTIPART_OVERHEAD_BYTES
    ) {
      const mb = Math.max(1, Math.round(limits.maxBytes / (1024 * 1024)));
      return apiFailure(
        413,
        "PAYLOAD_TOO_LARGE",
        `The upload is larger than the ${mb} MB limit.`,
      );
    }

    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      return apiFailure(
        422,
        "VALIDATION_ERROR",
        "Upload the file as multipart/form-data in the file field.",
      );
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return apiFailure(
        400,
        "VALIDATION_ERROR",
        "The multipart upload could not be read.",
      );
    }

    const entry = form.get("file");
    if (!entry || typeof entry === "string") {
      return validationFailure("Choose an .xlsx or .csv file in the file field.");
    }
    const file = entry as File;

    const filename = (file.name || "upload").slice(0, 255);
    const mimeType = file.type || "";
    const declaredSize = file.size;
    validateImportFileMeta({
      filename,
      mimeType,
      size: declaredSize,
      maxBytes: limits.maxBytes,
    });

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length > limits.maxBytes) {
      const mb = Math.max(1, Math.round(limits.maxBytes / (1024 * 1024)));
      return apiFailure(
        413,
        "PAYLOAD_TOO_LARGE",
        `The file is larger than the ${mb} MB upload limit.`,
      );
    }

    // A missing Groq key is a configuration error, not an empty import.
    let groqModel: string;
    try {
      groqModel = getGroqConfig().model;
    } catch (error) {
      if (error instanceof GroqConfigError) {
        return apiFailure(503, "SERVICE_UNAVAILABLE", error.message);
      }
      throw error;
    }

    let parsed: ParsedImportFile;
    try {
      parsed = await parseSpreadsheet({
        filename,
        mimeType,
        buffer,
        maxBytes: limits.maxBytes,
        maxRows: limits.maxRows,
      });
    } catch (error) {
      return importErrorResponse(error);
    }

    const fileSha256 = createHash("sha256").update(buffer).digest("hex");
    const db = getDb();

    const duplicate = await db.inventoryImportBatch.findFirst({
      where: {
        holderId: user.holderId,
        fileSha256,
        status: { not: "FAILED" },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, originalFilename: true, status: true, createdAt: true },
    });
    if (duplicate) {
      return apiFailure(
        409,
        "CONFLICT",
        "This exact file was already imported for your holder. Open the existing batch instead of uploading it again.",
        {
          batchId: duplicate.id,
          originalFilename: duplicate.originalFilename,
          status: duplicate.status,
          createdAt: duplicate.createdAt.toISOString(),
        },
      );
    }

    const batch = await db.$transaction(async (tx) => {
      const created = await tx.inventoryImportBatch.create({
        data: {
          holderId: user.holderId,
          uploadedById: user.id,
          originalFilename: filename,
          fileType: parsed.fileType,
          fileSize: buffer.length,
          fileSha256,
          status: "PROCESSING",
          headersDetected: parsed.headersDetected,
          totalRows: parsed.rows.length,
          processedRows: 0,
          groqModel,
          rows: {
            create: parsed.rows.map((row) => ({
              rowNumber: row.rowNumber,
              rawData: row.rawData as unknown as Prisma.InputJsonValue,
              rawText: row.rawText,
              validationStatus: "PENDING",
              validationErrors: [] as unknown as Prisma.InputJsonValue,
              validationWarnings: row.rawData.warnings as unknown as Prisma.InputJsonValue,
              reviewStatus: "PENDING",
            })),
          },
        },
        include: { uploadedBy: uploaderSelect, rows: rowStatusSelect },
      });

      await tx.auditLog.create({
        data: {
          action: "inventory.import.uploaded",
          entityType: "InventoryImportBatch",
          entityId: created.id,
          actorId: user.id,
          summary: `Inventory import ${created.originalFilename} uploaded for holder ${user.holder.code} with ${parsed.rows.length} row${parsed.rows.length === 1 ? "" : "s"}.`,
          metadata: {
            holderId: user.holderId,
            fileType: parsed.fileType,
            fileSize: buffer.length,
            fileSha256,
            totalRows: parsed.rows.length,
            headersDetected: parsed.headersDetected,
            groqModel,
            warnings: parsed.warnings.slice(0, 10),
          },
        },
      });

      return created;
    });

    // Do not hold the HTTP request open while Groq runs. The batch moves to
    // REVIEW or FAILED in the background and is polled by the review screen.
    void runImportProcessing(batch.id);

    return apiSuccess(serializeBatchSummary(batch, batch.rows), { status: 201 });
  } catch (error) {
    return importErrorResponse(error);
  }
}
