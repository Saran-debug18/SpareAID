/**
 * Import approval query-count & cross-region latency resilience test.
 *
 * Uses an instrumented Prisma client against real PostgreSQL with simulated
 * production-like latency (~250ms per DB query) to verify `approveImportRow`
 * avoids Prisma P2028 5-second transaction timeouts across sequential rows.
 */

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { approveImportRow, rejectImportRow } from "../src/lib/import/review-service.ts";
import { storedFromGroqRow } from "../src/lib/groq/schema.ts";

try {
  process.loadEnvFile(".env");
} catch {}

const baseDb = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });
const RUN = `${Date.now().toString(36)}`.toUpperCase();
const RUN_NUM = String(Date.now()).slice(-4);

let queryCount = 0;
let simulatedLatencyMs = 0;

const instrumentedDb = baseDb.$extends({
  query: {
    $allOperations: async ({ args, query }) => {
      queryCount += 1;
      if (simulatedLatencyMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, simulatedLatencyMs));
      }
      return query(args);
    },
  },
}) as unknown as PrismaClient;

let holderId = "";
let userId = "";
let batchId = "";
const createdInventoryIds: string[] = [];
const rowIds: string[] = [];

before(async () => {
  const holder = await baseDb.holder.create({
    data: {
      code: `IL-${RUN_NUM}`.slice(0, 32),
      name: `Import Latency Holder ${RUN}`,
      active: true,
    },
  });
  holderId = holder.id;

  const user = await baseDb.user.create({
    data: {
      email: `import.latency.${RUN.toLowerCase()}@spareaid.invalid`,
      name: "Import Latency Tester",
      role: "HOLDER",
      holderId: holder.id,
    },
  });
  userId = user.id;

  const makeExtracted = (designation: string, qty: number, warning?: string) =>
    storedFromGroqRow(
      {
        rowId: designation,
        designation,
        manufacturer: "SKF",
        condition: "NEW",
        quantity: qty,
        boreMm: warning ? null : 25,
        outerDiameterMm: warning ? null : 52,
        widthMm: warning ? null : 15,
        unit: "pcs",
        manufacturerPartNumber: null,
        partDescription: null,
        binLocation: "A1",
        category: "bearing",
        additionalSpecifications: null,
        confidence: 0.95,
        warnings: warning ? [warning] : [],
        fieldBasis: {
          designation: "stated",
          manufacturer: "stated",
          condition: "stated",
          quantity: "stated",
          boreMm: warning ? "unknown" : "stated",
          outerDiameterMm: warning ? "unknown" : "stated",
          widthMm: warning ? "unknown" : "stated",
          manufacturerPartNumber: "unknown",
          partDescription: "unknown",
          binLocation: "stated",
          unit: "stated",
          category: "stated",
          additionalSpecifications: "unknown",
        },
      },
      "mock-model",
    );

  const batch = await baseDb.inventoryImportBatch.create({
    data: {
      holderId,
      uploadedById: userId,
      originalFilename: `latency-${RUN}.xlsx`,
      fileType: "XLSX",
      fileSize: 1024,
      fileSha256: `latency_${RUN}_${Date.now()}`.slice(0, 64),
      status: "REVIEW",
      totalRows: 4,
      processedRows: 4,
      groqModel: "mock-model",
      rows: {
        create: [
          {
            rowNumber: 2,
            rawData: { rowNumber: 2, values: {}, warnings: [] },
            rawText: "6205-2RS SKF NEW 5",
            extractedData: makeExtracted("6205-2RS", 5) as object,
            validationStatus: "VALID",
            validationErrors: [],
            validationWarnings: [],
            reviewStatus: "PENDING",
          },
          {
            rowNumber: 3,
            rawData: { rowNumber: 3, values: {}, warnings: [] },
            rawText: "6205-ZZ SKF NEW 4",
            extractedData: makeExtracted("6205-ZZ", 4) as object,
            validationStatus: "VALID",
            validationErrors: [],
            validationWarnings: [],
            reviewStatus: "PENDING",
          },
          {
            rowNumber: 4,
            rawData: { rowNumber: 4, values: {}, warnings: [] },
            rawText: "6205-E2Z SKF NEW 3",
            extractedData: makeExtracted("6205-E2Z", 3, "Missing dimensions") as object,
            validationStatus: "WARNINGS",
            validationErrors: [],
            validationWarnings: ["Missing dimensions"],
            reviewStatus: "PENDING",
          },
          {
            rowNumber: 5,
            rawData: { rowNumber: 5, values: {}, warnings: [] },
            rawText: "INVALID ROW",
            extractedData: Prisma.DbNull,
            validationStatus: "INVALID",
            validationErrors: ["Missing designation"],
            validationWarnings: [],
            reviewStatus: "PENDING",
          },
        ],
      },
    },
    include: { rows: { orderBy: { rowNumber: "asc" } } },
  });
  batchId = batch.id;
  for (const r of batch.rows) {
    rowIds.push(r.id);
  }
});

after(async () => {
  await baseDb.auditLog.deleteMany({
    where: {
      OR: [
        { entityId: { in: [...rowIds, ...createdInventoryIds, batchId] } },
        { actorId: userId },
      ],
    },
  }).catch(() => {});
  if (createdInventoryIds.length > 0) {
    await baseDb.inventoryItem.deleteMany({ where: { id: { in: createdInventoryIds } } }).catch(() => {});
  }
  if (batchId) {
    await baseDb.inventoryImportBatch.delete({ where: { id: batchId } }).catch(() => {});
  }
  if (userId) {
    await baseDb.user.delete({ where: { id: userId } }).catch(() => {});
  }
  if (holderId) {
    await baseDb.holder.delete({ where: { id: holderId } }).catch(() => {});
  }
  await baseDb.$disconnect();
});

describe("Import approval query optimization & cross-region latency resilience", () => {
  it("completes 3 sequential approvals under 260ms simulated per-query latency within bounded queries and completes batch", async () => {
    simulatedLatencyMs = 260;

    for (let i = 0; i < 3; i += 1) {
      queryCount = 0;
      const started = Date.now();
      const result = await approveImportRow(instrumentedDb, {
        holderId,
        batchId,
        rowId: rowIds[i],
        actor: { id: userId, name: "Import Latency Tester" },
      });
      const elapsedMs = Date.now() - started;
      createdInventoryIds.push(result.item.id);
      assert.equal(result.row.reviewStatus, "APPROVED");
      assert.ok(
        queryCount <= 11,
        `Expected <= 11 operations inside approveImportRow, saw ${queryCount}`,
      );
      assert.ok(
        elapsedMs < 14_000,
        `Approval ${i + 1} elapsed ${elapsedMs}ms under 260ms RTT`,
      );
    }

    // Reject final invalid row and confirm batch becomes COMPLETED
    const rejected = await rejectImportRow(instrumentedDb, {
      holderId,
      batchId,
      rowId: rowIds[3],
      actorId: userId,
      reason: "Invalid row in latency test",
    });
    assert.equal(rejected.reviewStatus, "REJECTED");

    const batch = await baseDb.inventoryImportBatch.findUnique({ where: { id: batchId } });
    assert.equal(batch?.status, "COMPLETED");
  });
});
