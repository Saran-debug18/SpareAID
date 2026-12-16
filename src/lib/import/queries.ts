import type { PrismaClient } from "@prisma/client";
import { serializeBatchSummary } from "./dto.ts";

const uploaderSelect = {
  select: { id: true, name: true, email: true },
} as const;

const rowStatusSelect = {
  select: { reviewStatus: true, validationStatus: true },
} as const;

/** List a holder's recent spreadsheet import batches without redundant tx overhead. */
export async function listHolderImportBatches(db: PrismaClient, holderId: string) {
  const [total, batches] = await Promise.all([
    db.inventoryImportBatch.count({ where: { holderId } }),
    db.inventoryImportBatch.findMany({
      where: { holderId },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 50,
      include: { uploadedBy: uploaderSelect, rows: rowStatusSelect },
    }),
  ]);

  return {
    items: batches.map((batch) => serializeBatchSummary(batch, batch.rows)),
    total,
  };
}
