// Real end-to-end smoke test for spreadsheet import with the live Groq API.
//
// Needs a running SpareAid server that uses the real GROQ_API_KEY and
// GROQ_MODEL from .env, plus the live Supabase database.
//
// Run: node scripts/smoke-groq-import.mjs
// It creates one holder and one engineer, uploads one CSV row, waits for Groq
// extraction, approves the row, checks inventory and MA-1.2 matching, then
// removes everything it created. It never prints the API key.

import { PrismaClient } from "@prisma/client";
import {
  BASE_URL,
  cleanupIdentities,
  createIdentity,
} from "../tests/helpers/auth.mjs";

const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });
const RUN = Date.now().toString(36).toUpperCase();
const created = {
  holderIds: [],
  holderCodes: [],
  inventoryIds: [],
  requestIds: [],
  userIds: [],
  authUserIds: [],
  auditEntityIds: [],
};

function fail(message, detail) {
  console.error(`SMOKE FAILED: ${message}`);
  if (detail !== undefined) console.error(JSON.stringify(detail, null, 2));
  process.exitCode = 1;
}

async function uploadCsv(cookie, filename, text) {
  const form = new FormData();
  form.append("file", new Blob([Buffer.from(text, "utf8")], { type: "text/csv" }), filename);
  const response = await fetch(`${BASE_URL}/api/inventory/imports`, {
    method: "POST",
    headers: { cookie },
    body: form,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function pollBatch(api, batchId, timeoutMs = 60_000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    const res = await api(`/api/inventory/imports/${batchId}`);
    if (res.status === 200) {
      last = res.body.data;
      if (["REVIEW", "FAILED", "COMPLETED"].includes(last.status)) return last;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return last;
}

try {
  await db.$queryRaw`SELECT 1`;

  const holder = await db.holder.create({
    data: { code: `SM-${RUN}`.slice(0, 32), name: "Groq Smoke Holder", active: true, country: "DE" },
    select: { id: true, code: true },
  });
  created.holderIds.push(holder.id);
  created.holderCodes.push(holder.code);

  const holderAccount = await createIdentity(db, {
    email: `groq.smoke.holder.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Groq Smoke Holder",
    role: "HOLDER",
    holderId: holder.id,
  });
  const engineer = await createIdentity(db, {
    email: `groq.smoke.engineer.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Groq Smoke Engineer",
    role: "ENGINEER",
  });
  for (const identity of [holderAccount, engineer]) {
    created.userIds.push(identity.user.id);
    created.authUserIds.push(identity.authUser.id);
  }

  const csv = [
    "Description,Qty,Condition,Bin",
    '"SKF 6205-2RS NEW qty 5 pcs bore 25 mm outer diameter 52 mm width 15 mm",5,NEW,E2E-01',
  ].join("\n");

  const upload = await uploadCsv(holderAccount.session.cookie, "groq-smoke.csv", csv);
  if (upload.status !== 201) {
    fail(`upload returned HTTP ${upload.status}`, upload.body);
  } else {
    const batchId = upload.body.data.id;
    const batch = await pollBatch(holderAccount.api, batchId);
    if (!batch || batch.status !== "REVIEW") {
      fail(`batch did not reach REVIEW (status=${batch?.status})`, {
        errorMessage: batch?.errorMessage,
        rows: batch?.rows?.map((row) => ({
          validationStatus: row.validationStatus,
          validationErrors: row.validationErrors,
        })),
      });
    } else {
      const row = batch.rows[0];
      const extracted = row.extractedData;
      console.log("EXTRACTION", JSON.stringify({
        model: batch.groqModel,
        validationStatus: row.validationStatus,
        validationErrors: row.validationErrors,
        validationWarnings: row.validationWarnings,
        partDescription: extracted?.partDescription,
        manufacturer: extracted?.manufacturer,
        designation: extracted?.designation,
        quantity: extracted?.quantity,
        unit: extracted?.unit,
        condition: extracted?.condition,
        boreMm: extracted?.boreMm,
        outerDiameterMm: extracted?.outerDiameterMm,
        widthMm: extracted?.widthMm,
        fieldBasis: extracted?.fieldBasis,
        confidence: extracted?.confidence,
      }));

      if (row.validationStatus === "INVALID") {
        fail("extraction produced validation errors", row.validationErrors);
      } else {
        const inferred = Object.entries(extracted.fieldBasis)
          .filter(([field, basis]) => basis === "inferred" && extracted[field] !== null)
          .map(([field]) => field);
        const approve = await holderAccount.api(
          `/api/inventory/imports/${batchId}/rows/${row.id}/approve`,
          {
            method: "POST",
            body: JSON.stringify({ confirmInferred: inferred.length > 0 }),
          },
        );
        if (approve.status !== 200) {
          fail(`approval returned HTTP ${approve.status}`, approve.body);
        } else {
          const item = approve.body.data.inventoryItem;
          created.inventoryIds.push(item.id);
          console.log("APPROVED", JSON.stringify({
            inventoryItemId: item.id,
            designation: item.designation,
            manufacturer: item.manufacturer,
            recordedQuantity: item.recordedQuantity,
            confirmedQuantity: item.confirmedQuantity,
            boreMm: item.boreMm,
            outerDiameterMm: item.outerDiameterMm,
            widthMm: item.widthMm,
            freshnessStale: item.freshness.stale,
            inferredConfirmed: inferred,
          }));

          const inventory = await holderAccount.api("/api/inventory?pageSize=100");
          const listed = inventory.body?.data?.some((entry) => entry.id === item.id);

          const request = await engineer.api("/api/requests", {
            method: "POST",
            body: JSON.stringify({
              designation: item.designation,
              manufacturer: item.manufacturer,
              quantity: 1,
              urgency: "STOCK_TOP_UP",
              boreMm: item.boreMm ?? undefined,
              outerDiameterMm: item.outerDiameterMm ?? undefined,
              widthMm: item.widthMm ?? undefined,
            }),
          });
          if (request.status !== 201) {
            fail(`request creation returned HTTP ${request.status}`, request.body);
          } else {
            created.requestIds.push(request.body.data.id);
            const matches = await engineer.api(`/api/requests/${request.body.data.id}/matches`);
            const candidate = matches.body?.data?.tiers?.matches?.find(
              (entry) => entry.inventoryItemId === item.id,
            );
            console.log("MATCHING", JSON.stringify({
              inventoryListed: Boolean(listed),
              listedInMatches: Boolean(candidate),
              tier: candidate?.tier,
              freshnessStale: candidate?.freshness?.stale,
              ruleSetVersion: matches.body?.data?.ruleSetVersion,
            }));
            if (!listed || !candidate) {
              fail("approved item did not appear in inventory and matching");
            } else {
              console.log("SMOKE OK");
            }
          }
        }
      }
    }
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  await cleanupIdentities(db, created);
  await db.$disconnect();
}
