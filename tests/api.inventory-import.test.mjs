// Inventory import integration tests.
//
// LIVE application and database, DETERMINISTIC Groq mock:
//   - The app server must be started with:
//       GROQ_API_BASE_URL=http://127.0.0.1:4010/openai/v1
//       GROQ_API_KEY=mock-groq-key-not-real
//       GROQ_MODEL=mock-model
//       GROQ_TIMEOUT_MS=1200
//   - This test process starts the mock Groq server on 127.0.0.1:4010.
//   - Supabase Auth and PostgreSQL are real. Test accounts, holders, batches,
//     inventory items and requests are removed at the end.
//
// Run: TEST_BASE_URL=http://127.0.0.1:3000 npm run test:api:import
// Never point this at production data.

import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";
import {
  BASE_URL,
  apiClient,
  cleanupIdentities,
  createIdentity,
} from "./helpers/auth.mjs";

const MOCK_PORT = Number(process.env.MOCK_GROQ_PORT ?? 4010);
const MOCK_KEY = process.env.TEST_MOCK_GROQ_KEY ?? "mock-groq-key-not-real";
const RUN = Date.now().toString(36).toUpperCase();
const HOLDER_A_CODE = `IA-${RUN}`.slice(0, 32);
const HOLDER_B_CODE = `IB-${RUN}`.slice(0, 32);
const ENGINEER_EMAIL = `import.engineer.${RUN.toLowerCase()}@spareaid.invalid`;
const ADMIN_EMAIL = `import.admin.${RUN.toLowerCase()}@spareaid.invalid`;

const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL, log: [] });
const created = {
  holderIds: [],
  holderCodes: [],
  inventoryIds: [],
  requestIds: [],
  userIds: [],
  authUserIds: [],
  auditEntityIds: [],
};

const anon = apiClient();
let holderA;
let holderB;
let engineer;
let admin;
let holderAAccount;
let holderBAccount;

// ---------------------------------------------------------- mock Groq ---

const mockRequests = [];

function keyMatch(columns, names) {
  for (const [key, value] of Object.entries(columns ?? {})) {
    const lower = key.toLowerCase();
    if (names.some((name) => lower === name || lower.includes(name))) {
      if (value !== null && value !== undefined && String(value).trim() !== "") {
        return String(value).trim();
      }
    }
  }
  return "";
}

function makeFieldBasis(values, overrides = {}) {
  const basis = {};
  for (const field of Object.keys(values)) {
    basis[field] = values[field] === null ? "unknown" : "stated";
  }
  return { ...basis, ...overrides };
}

function mockExtractRow(input) {
  const text = String(input.rawText ?? "");
  const columns = input.rawData?.columns ?? {};
  const values = {
    partDescription: null,
    manufacturer: null,
    designation: null,
    manufacturerPartNumber: null,
    category: null,
    quantity: null,
    unit: null,
    condition: null,
    boreMm: null,
    outerDiameterMm: null,
    widthMm: null,
    binLocation: null,
    additionalSpecifications: null,
  };

  const description =
    keyMatch(columns, ["description", "desc", "part description", "item"]) || text;
  values.partDescription = description || null;

  if (text.includes("[UNKNOWN]")) {
    return {
      rowId: input.rowId,
      ...values,
      fieldBasis: makeFieldBasis(values),
      confidence: 0.2,
      warnings: ["No usable part fields were found."],
    };
  }

  const manufacturer =
    keyMatch(columns, ["manufacturer", "brand", "maker"]) ||
    (/(?:^|[^A-Z0-9])(SKF|FAG|NSK|NTN|INA)(?:[^A-Z0-9]|$)/i.exec(text)?.[1] ?? "").toUpperCase();
  values.manufacturer = manufacturer || null;

  const designation =
    keyMatch(columns, ["designation", "part no", "part number"]) ||
    /\b(?:(?:NU|N|QJ)\d{2,5}|\d{2,5}(?:\/\d{1,3})?)(?:-[A-Z0-9]{1,6})*\b/i.exec(text)?.[0]?.toUpperCase() ||
    "";
  values.designation = text.includes("[INVALID]") ? null : designation || null;

  const quantityColumn = keyMatch(columns, ["qty", "quantity", "stock"]);
  const quantityMatch =
    quantityColumn || /(?:qty|quantity|stock)\s*:?\s*(\d+)/i.exec(text)?.[1] || "";
  values.quantity = quantityMatch ? Number(quantityMatch) : null;
  values.unit = /\bpcs\b/i.test(text) || /pcs/i.test(keyMatch(columns, ["unit"])) ? "pcs" : null;

  const conditionColumn = keyMatch(columns, ["condition", "state"]).toUpperCase();
  const conditionMatch = /\b(NEW|USED|REFURBISHED)\b/i.exec(text)?.[1]?.toUpperCase() ?? "";
  const condition = conditionColumn || conditionMatch;
  values.condition = text.includes("[INVALID]") ? null : ["NEW", "USED", "REFURBISHED"].includes(condition) ? condition : null;

  const dims = /\b(\d{1,4})\s*x\s*(\d{1,4})\s*x\s*(\d{1,4})\b/i.exec(text);
  if (dims && !text.includes("[INVALID]")) {
    values.boreMm = Number(dims[1]);
    values.outerDiameterMm = Number(dims[2]);
    values.widthMm = Number(dims[3]);
  }

  values.binLocation = keyMatch(columns, ["bin", "location", "shelf"]) || (/\bbin\s*([A-Z0-9-]+)/i.exec(text)?.[1] ?? null);
  values.manufacturerPartNumber = keyMatch(columns, ["mpn", "oem"]) || null;
  values.category = keyMatch(columns, ["category", "group"]) || null;
  values.additionalSpecifications = keyMatch(columns, ["notes", "specification", "remarks"]) || null;

  const basisOverrides = {};
  if (text.includes("[INFERRED]")) {
    if (values.boreMm === null) values.boreMm = 25;
    basisOverrides.boreMm = "inferred";
  }

  const confidence = text.includes("[LOW_CONF]") ? 0.4 : 0.93;
  return {
    rowId: input.rowId,
    ...values,
    fieldBasis: makeFieldBasis(values, basisOverrides),
    fieldConfidence: {
      designation: 0.95,
      manufacturer: 0.9,
      quantity: 0.9,
      ...(text.includes("[INFERRED]") ? { boreMm: 0.35 } : { boreMm: 0.9 }),
    },
    confidence,
    warnings: text.includes("[WARN]") ? ["Check the unit and quantity."] : [],
  };
}

function sendChatResponse(res, content, status = 200, headers = {}) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(
    JSON.stringify({
      id: "chatcmpl-mock",
      choices: [{ index: 0, message: { role: "assistant", content } }],
    }),
  );
}

const mockServer = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      mockRequests.push({ url: req.url, headers: req.headers, body });
      const userMessage = body.messages?.find((message) => message.role === "user")?.content ?? "";
      const jsonStart = userMessage.indexOf("[");
      const inputs = jsonStart >= 0 ? JSON.parse(userMessage.slice(jsonStart)) : [];
      const allText = inputs.map((input) => input.rawText ?? "").join("\n");

      if (allText.includes("[RATE_LIMIT]")) {
        sendChatResponse(res, JSON.stringify({ error: { message: "rate limit" } }), 429, {
          "retry-after": "1",
        });
        return;
      }
      if (allText.includes("[BAD_JSON]")) {
        sendChatResponse(res, "this is definitely not json");
        return;
      }
      if (allText.includes("[TIMEOUT]")) {
        setTimeout(() => {
          sendChatResponse(res, JSON.stringify({ rows: inputs.map(mockExtractRow) }));
        }, 3000);
        return;
      }
      sendChatResponse(res, JSON.stringify({ rows: inputs.map(mockExtractRow) }));
    } catch (error) {
      sendChatResponse(res, JSON.stringify({ error: { message: String(error) } }), 500);
    }
  });
});

await new Promise((resolve, reject) => {
  mockServer.once("error", reject);
  mockServer.listen(MOCK_PORT, "127.0.0.1", resolve);
});

await (async () => {
  try {
    const response = await fetch(`${BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(5000),
    });
    const body = await response.json().catch(() => null);
    if (!body || body.data?.service !== "spareaid-api") {
      console.error(`\n${BASE_URL}/api/health is not the SpareAid API. Set TEST_BASE_URL.\n`);
      process.exit(1);
    }
  } catch {
    console.error(`\nCannot reach ${BASE_URL}. Start the dev server with the mock Groq environment.\n`);
    process.exit(1);
  }
})();

before(async () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set.");
  await db.$queryRaw`SELECT 1`;

  for (const [code, name] of [
    [HOLDER_A_CODE, "Import Test Holder A"],
    [HOLDER_B_CODE, "Import Test Holder B"],
  ]) {
    const holder = await db.holder.create({
      data: {
        code,
        name,
        active: true,
        country: "DE",
        contactEmail: `private-${code.toLowerCase()}@example.invalid`,
        contactName: "Private Holder Contact",
        phone: "+49 40 999999",
        latitude: 53.55,
        longitude: 9.99,
      },
      select: { id: true, code: true, name: true },
    });
    created.holderIds.push(holder.id);
    created.holderCodes.push(holder.code);
  }
  const holderARow = await db.holder.findUnique({ where: { code: HOLDER_A_CODE } });
  const holderBRow = await db.holder.findUnique({ where: { code: HOLDER_B_CODE } });
  holderA = { id: holderARow.id, code: holderARow.code, name: holderARow.name };
  holderB = { id: holderBRow.id, code: holderBRow.code, name: holderBRow.name };

  holderAAccount = await createIdentity(db, {
    email: `import.holder.a.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Import Holder Alpha",
    role: "HOLDER",
    holderId: holderA.id,
  });
  holderBAccount = await createIdentity(db, {
    email: `import.holder.b.${RUN.toLowerCase()}@spareaid.invalid`,
    name: "Import Holder Bravo",
    role: "HOLDER",
    holderId: holderB.id,
  });
  engineer = await createIdentity(db, {
    email: ENGINEER_EMAIL,
    name: "Import Test Engineer",
    role: "ENGINEER",
  });
  admin = await createIdentity(db, {
    email: ADMIN_EMAIL,
    name: "Import Test Admin",
    role: "ADMIN",
  });

  for (const identity of [holderAAccount, holderBAccount, engineer, admin]) {
    created.userIds.push(identity.user.id);
    created.authUserIds.push(identity.authUser.id);
  }
});

after(async () => {
  mockServer.closeAllConnections?.();
  await new Promise((resolve) => mockServer.close(resolve));
  await cleanupIdentities(db, created);
  await db.$disconnect();
});

// ------------------------------------------------------------ helpers ---

function csvBuffer(lines) {
  return Buffer.from(lines.join("\n") + "\n", "utf8");
}

async function uploadFile(cookie, { filename, bytes, mime, fields = {} }) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime }), filename);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  const headers = {};
  if (cookie) headers.cookie = cookie;
  const response = await fetch(`${BASE_URL}/api/inventory/imports`, {
    method: "POST",
    headers,
    body: form,
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body, text };
}

async function pollBatch(api, batchId, { timeoutMs = 15000, want } = {}) {
  const accept = want ?? ((status) => ["REVIEW", "COMPLETED", "FAILED"].includes(status));
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    const res = await api(`/api/inventory/imports/${encodeURIComponent(batchId)}`);
    if (res.status === 200) {
      last = res.body.data;
      if (accept(last.status)) return last;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    `Timed out waiting for batch ${batchId}. Last state: ${JSON.stringify(
      last ? { status: last.status, processedRows: last.processedRows, totalRows: last.totalRows, errorMessage: last.errorMessage } : null,
    )}`,
  );
}

async function buildXlsx(fill) {
  const workbook = new ExcelJS.Workbook();
  fill(workbook);
  const raw = await workbook.xlsx.writeBuffer();
  return Buffer.from(raw);
}

let forgedBatchId = null;
let mainBatch = null;
let mainApprovedItem = null;
let mainIncompleteItem = null;

// --------------------------------------------------------------- tests ---

describe("1. authentication, roles and holder isolation", () => {
  it("rejects unauthenticated, engineer and admin uploads and history reads", async () => {
    const bytes = csvBuffer(["Description,Qty", "SKF 6205-2RS NEW 25x52x15 qty 5 pcs,5"]);

    const anonUpload = await uploadFile("", {
      filename: "unauth.csv",
      bytes,
      mime: "text/csv",
    });
    assert.equal(anonUpload.status, 401, anonUpload.text);
    assert.equal(anonUpload.body.error.code, "UNAUTHORIZED");

    const anonList = await anon("/api/inventory/imports");
    assert.equal(anonList.status, 401, anonList.text);

    const engineerUpload = await uploadFile(engineer.session.cookie, {
      filename: "engineer.csv",
      bytes,
      mime: "text/csv",
    });
    assert.equal(engineerUpload.status, 403, engineerUpload.text);

    const adminUpload = await uploadFile(admin.session.cookie, {
      filename: "admin.csv",
      bytes,
      mime: "text/csv",
    });
    assert.equal(adminUpload.status, 403, adminUpload.text);

    assert.equal((await engineer.api("/api/inventory/imports")).status, 403);
    assert.equal((await admin.api("/api/inventory/imports")).status, 403);

    const createdByOthers = await db.inventoryImportBatch.count({
      where: { uploadedById: { in: [engineer.user.id, admin.user.id] } },
    });
    assert.equal(createdByOthers, 0, "unauthorized uploads leave no batch");
  });

  it("uses the session holder even when the form sends another holderId and holderCode", async () => {
    const bytes = csvBuffer([
      "Description,Qty,Condition,Bin",
      '"SKF 6205-2RS NEW 25x52x15 qty 5 pcs",5,NEW,A-01-02',
    ]);
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "forged-holder.csv",
      bytes,
      mime: "text/csv",
      fields: { holderId: holderB.id, holderCode: HOLDER_B_CODE },
    });
    assert.equal(res.status, 201, res.text);
    forgedBatchId = res.body.data.id;
    assert.equal(res.body.data.holderId, holderA.id, "the session holder wins");

    const row = await db.inventoryImportBatch.findUnique({ where: { id: forgedBatchId } });
    assert.equal(row.holderId, holderA.id);
    assert.equal(row.uploadedById, holderAAccount.user.id);

    const batch = await pollBatch(holderAAccount.api, forgedBatchId);
    assert.equal(batch.holderId, holderA.id);

    // Holder B cannot read or touch holder A's batch or row.
    const crossRead = await holderBAccount.api(`/api/inventory/imports/${forgedBatchId}`);
    assert.equal(crossRead.status, 403, crossRead.text);

    const rowId = batch.rows[0].id;
    const rowPath = `/api/inventory/imports/${forgedBatchId}/rows/${rowId}`;
    assert.equal(
      (await holderBAccount.api(rowPath, { method: "PATCH", body: JSON.stringify({ quantity: 99 }) })).status,
      403,
    );
    assert.equal(
      (await holderBAccount.api(`${rowPath}/approve`, { method: "POST", body: JSON.stringify({}) })).status,
      403,
    );
    assert.equal(
      (await holderBAccount.api(`${rowPath}/reject`, { method: "POST", body: JSON.stringify({}) })).status,
      403,
    );

    const listB = await holderBAccount.api("/api/inventory/imports");
    assert.equal(listB.status, 200, listB.text);
    assert.equal(listB.body.data.some((entry) => entry.id === forgedBatchId), false);

    const listA = await holderAAccount.api("/api/inventory/imports");
    assert.equal(listA.status, 200, listA.text);
    assert.ok(listA.body.data.some((entry) => entry.id === forgedBatchId));

    // Reject the row so the forged batch is closed before later tests.
    const rejected = await holderAAccount.api(`${rowPath}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason: "Holder isolation fixture." }),
    });
    assert.equal(rejected.status, 200, rejected.text);

    // Anonymous requests cannot read the batch either.
    assert.equal((await anon(`/api/inventory/imports/${forgedBatchId}`)).status, 401);
  });

  it("serves the import page without exposing the Groq key and denies non-holders", async () => {
    const page = await holderAAccount.api("/inventory/import");
    assert.equal(page.status, 200, page.text.slice(0, 300));
    assert.ok(page.text.includes("IMPORT INVENTORY"));
    assert.equal(page.text.includes(MOCK_KEY), false, "the Groq key must not reach the browser");

    const engineerPage = await engineer.api("/inventory/import");
    assert.equal(engineerPage.status, 200);
    assert.ok(engineerPage.text.includes("Not authorized for this screen"));
  });
});

describe("2. CSV upload, extraction, human review, approval, inventory and matching", () => {
  it("uploads a valid CSV and extracts rows with raw row numbers, raw cells and structured fields", async () => {
    const bytes = csvBuffer([
      "Description,Qty,Condition,Bin",
      '"SKF 6205-2RS NEW 25x52x15 qty 5 pcs",5,NEW,A-01-02',
      '"FAG 6305-2RS USED qty 3 pcs 25x62x17",3,USED,B-02-03',
      '"NTN 6001-2RS NEW qty 2 pcs",2,NEW,',
    ]);
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "main-stock.csv",
      bytes,
      mime: "text/csv",
    });
    assert.equal(res.status, 201, res.text);
    assert.equal(res.body.data.holderId, holderA.id);
    assert.equal(res.body.data.totalRows, 3);
    assert.equal(res.body.data.headersDetected, true);

    mainBatch = await pollBatch(holderAAccount.api, res.body.data.id);
    assert.equal(mainBatch.status, "REVIEW", JSON.stringify(mainBatch.errorMessage));
    assert.equal(mainBatch.rows.length, 3);
    assert.deepEqual(mainBatch.rows.map((row) => row.rowNumber), [2, 3, 4]);

    const first = mainBatch.rows[0];
    assert.equal(first.rawData.columns.Description, "SKF 6205-2RS NEW 25x52x15 qty 5 pcs");
    assert.equal(first.rawData.columns.Bin, "A-01-02");
    assert.equal(first.extractedData.partDescription, "SKF 6205-2RS NEW 25x52x15 qty 5 pcs");
    assert.equal(first.extractedData.manufacturer, "SKF");
    assert.equal(first.extractedData.designation, "6205-2RS");
    assert.equal(first.extractedData.quantity, 5);
    assert.equal(first.extractedData.unit, "pcs");
    assert.equal(first.extractedData.condition, "NEW");
    assert.equal(first.extractedData.boreMm, 25);
    assert.equal(first.extractedData.outerDiameterMm, 52);
    assert.equal(first.extractedData.widthMm, 15);
    assert.equal(first.extractedData.binLocation, "A-01-02");
    assert.equal(first.extractedData.fieldBasis.designation, "stated");
    assert.equal(first.extractedData.confidence, 0.93);
    assert.equal(first.validationStatus, "VALID");
    assert.equal(first.reviewStatus, "PENDING");

    const third = mainBatch.rows[2];
    assert.equal(third.extractedData.designation, "6001-2RS");
    assert.equal(third.extractedData.boreMm, null);
    assert.equal(third.validationStatus, "WARNINGS");
    assert.ok(third.validationWarnings.some((warning) => warning.includes("No boundary dimensions")));
  });

  it("approves a row, writes the existing inventory record and audit rows, and rolls back nothing on success", async () => {
    const row = mainBatch.rows[0];
    const res = await holderAAccount.api(
      `/api/inventory/imports/${mainBatch.id}/rows/${row.id}/approve`,
      { method: "POST", body: JSON.stringify({}) },
    );
    assert.equal(res.status, 200, res.text);
    const result = res.body.data;
    mainApprovedItem = result.inventoryItem;

    assert.equal(result.row.reviewStatus, "APPROVED");
    assert.equal(result.row.reviewer.id, holderAAccount.user.id);
    assert.ok(result.row.reviewedAt);
    assert.equal(result.row.inventoryItemId, mainApprovedItem.id);
    assert.equal(mainApprovedItem.holderId, holderA.id);
    assert.equal(mainApprovedItem.designation, "6205-2RS");
    assert.equal(mainApprovedItem.manufacturer, "SKF");
    assert.equal(mainApprovedItem.recordedQuantity, 5);
    assert.equal(mainApprovedItem.confirmedQuantity, 5);
    assert.equal(mainApprovedItem.reservedQuantity, 0);
    assert.equal(mainApprovedItem.boreMm, 25);
    assert.equal(mainApprovedItem.outerDiameterMm, 52);
    assert.equal(mainApprovedItem.widthMm, 15);
    assert.equal(mainApprovedItem.lastVerifiedAt, null, "import does not claim a physical check");
    assert.equal(mainApprovedItem.freshness.stale, true);
    assert.equal(mainApprovedItem.freshness.confirmedAvailability, false);
    assert.equal(mainApprovedItem.freshness.basis, "recorded quantity only");
    created.inventoryIds.push(mainApprovedItem.id);

    const audit = await db.auditLog.findFirst({
      where: { action: "inventory.created", entityId: mainApprovedItem.id },
    });
    assert.ok(audit, "inventory.created audit row exists");
    assert.equal(audit.actorId, holderAAccount.user.id);
    assert.equal(audit.metadata.source, "import");
    assert.equal(audit.metadata.importBatchId, mainBatch.id);
    assert.equal(audit.metadata.importRowId, row.id);
    assert.equal(audit.metadata.attributeProvenance.boreMm, "stated");

    const approvalAudit = await db.auditLog.findFirst({
      where: { action: "inventory.import.row.approved", entityId: row.id },
    });
    assert.ok(approvalAudit);
    assert.equal(approvalAudit.actorId, holderAAccount.user.id);
    assert.equal(approvalAudit.metadata.inventoryItemId, mainApprovedItem.id);
    assert.equal(approvalAudit.metadata.confirmInferred, false);
  });

  it("shows the approved item in the existing inventory API with holder isolation", async () => {
    const list = await holderAAccount.api("/api/inventory?pageSize=100");
    assert.equal(list.status, 200, list.text);
    assert.ok(list.body.data.some((item) => item.id === mainApprovedItem.id));

    const search = await holderAAccount.api("/api/inventory?search=6205-2RS&pageSize=100");
    assert.equal(search.status, 200, search.text);
    assert.ok(search.body.data.some((item) => item.id === mainApprovedItem.id));

    const otherHolder = await holderBAccount.api("/api/inventory?pageSize=100");
    assert.equal(otherHolder.status, 200, otherHolder.text);
    assert.equal(otherHolder.body.data.some((item) => item.id === mainApprovedItem.id), false);

    assert.equal((await engineer.api("/api/inventory")).status, 403);

    const adminList = await admin.api("/api/inventory?pageSize=100");
    assert.equal(adminList.status, 200, adminList.text);
    assert.ok(adminList.body.data.some((item) => item.id === mainApprovedItem.id));

    for (const field of ["contactEmail", "phone", "latitude", "longitude", "lastVerifiedBy"]) {
      assert.equal(list.text.includes(field), false, `${field} must not leak from inventory`);
    }
  });

  it("edits and rejects a row without creating stock, and keeps the rejected row inspectable", async () => {
    const row = mainBatch.rows[1];
    const rowPath = `/api/inventory/imports/${mainBatch.id}/rows/${row.id}`;

    const edited = await holderAAccount.api(rowPath, {
      method: "PATCH",
      body: JSON.stringify({ quantity: 7, binLocation: "B-02-04" }),
    });
    assert.equal(edited.status, 200, edited.text);
    assert.equal(edited.body.data.extractedData.quantity, 7);
    assert.equal(edited.body.data.extractedData.fieldBasis.quantity, "human");
    assert.equal(edited.body.data.extractedData.fieldBasis.binLocation, "human");
    assert.ok(edited.body.data.extractedData.editedFields.includes("quantity"));
    assert.equal(edited.body.data.validationStatus, "VALID");
    assert.equal(edited.body.data.reviewStatus, "PENDING");

    const rejected = await holderAAccount.api(`${rowPath}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason: "Wrong condition on the shelf" }),
    });
    assert.equal(rejected.status, 200, rejected.text);
    assert.equal(rejected.body.data.reviewStatus, "REJECTED");
    assert.equal(rejected.body.data.rejectionReason, "Wrong condition on the shelf");
    assert.equal(rejected.body.data.reviewer.id, holderAAccount.user.id);
    assert.equal(rejected.body.data.inventoryItemId, null);

    const count = await db.inventoryItem.count({
      where: { holderId: holderA.id, designation: "6305-2RS" },
    });
    assert.equal(count, 0, "a rejected row must not create inventory");

    const locked = await holderAAccount.api(rowPath, {
      method: "PATCH",
      body: JSON.stringify({ quantity: 8 }),
    });
    assert.equal(locked.status, 409, locked.text);

    const detail = await holderAAccount.api(`/api/inventory/imports/${mainBatch.id}`);
    assert.equal(detail.status, 200, detail.text);
    const kept = detail.body.data.rows.find((entry) => entry.id === row.id);
    assert.ok(kept, "rejected row stays available for inspection");
    assert.equal(kept.rawText.includes("FAG 6305-2RS"), true);
    assert.equal(kept.extractedData.quantity, 7);
    assert.equal(kept.rejectionReason, "Wrong condition on the shelf");
  });

  it("approves a warning-only row without dimensions and completes the batch", async () => {
    const row = mainBatch.rows[2];
    const res = await holderAAccount.api(
      `/api/inventory/imports/${mainBatch.id}/rows/${row.id}/approve`,
      { method: "POST", body: JSON.stringify({}) },
    );
    assert.equal(res.status, 200, res.text);
    mainIncompleteItem = res.body.data.inventoryItem;
    created.inventoryIds.push(mainIncompleteItem.id);
    assert.equal(mainIncompleteItem.designation, "6001-2RS");
    assert.equal(mainIncompleteItem.boreMm, null);
    assert.equal(mainIncompleteItem.outerDiameterMm, null);
    assert.equal(mainIncompleteItem.widthMm, null);

    const detail = await holderAAccount.api(`/api/inventory/imports/${mainBatch.id}`);
    assert.equal(detail.status, 200, detail.text);
    assert.equal(detail.body.data.status, "COMPLETED");
    assert.equal(detail.body.data.counts.approved, 2);
    assert.equal(detail.body.data.counts.rejected, 1);
    assert.equal(detail.body.data.counts.pending, 0);
  });

  it("makes the approved import available to MA-1.2 without marking it physically checked or leaking private data", async () => {
    const request = await engineer.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6205-2RS",
        manufacturer: "SKF",
        quantity: 2,
        urgency: "LINE_STOPPED",
        boreMm: 25,
        outerDiameterMm: 52,
        widthMm: 15,
      }),
    });
    assert.equal(request.status, 201, request.text);
    created.requestIds.push(request.body.data.id);

    const matches = await engineer.api(`/api/requests/${request.body.data.id}/matches`);
    assert.equal(matches.status, 200, matches.text);
    assert.equal(matches.body.data.ruleSetVersion, "MA-1.2");

    const candidate = matches.body.data.tiers.matches.find(
      (entry) => entry.inventoryItemId === mainApprovedItem.id,
    );
    assert.ok(candidate, "the approved import appears as a T1 match");
    assert.equal(candidate.tier, "T1");
    assert.ok(typeof candidate.rank === "number" && candidate.rank >= 1, "a T1 match is ranked");
    assert.equal(candidate.holder.code, HOLDER_A_CODE);
    assert.equal(candidate.freshness.stale, true);
    assert.equal(candidate.freshness.confirmedAvailability, false);
    assert.equal(candidate.availability.availableQuantity, 5);
    assert.equal(matches.text.includes("A-01-02"), false, "bin location must not leak to matching");
    assert.equal(matches.text.includes("private-"), false, "holder private data must not leak");

    // Incomplete approved stock is evaluated but cannot become a T1 match.
    const incompleteRequest = await engineer.api("/api/requests", {
      method: "POST",
      body: JSON.stringify({
        designation: "6001-2RS",
        quantity: 1,
        urgency: "STOCK_TOP_UP",
        boreMm: 12,
        outerDiameterMm: 28,
        widthMm: 8,
      }),
    });
    assert.equal(incompleteRequest.status, 201, incompleteRequest.text);
    created.requestIds.push(incompleteRequest.body.data.id);

    const incompleteMatches = await engineer.api(
      `/api/requests/${incompleteRequest.body.data.id}/matches`,
    );
    assert.equal(incompleteMatches.status, 200, incompleteMatches.text);
    assert.equal(
      incompleteMatches.body.data.tiers.matches.some(
        (entry) => entry.inventoryItemId === mainIncompleteItem.id,
      ),
      false,
      "missing dimensions must not become a T1 or T3 match",
    );
    const unverified = incompleteMatches.body.data.tiers.unverified.find(
      (entry) => entry.inventoryItemId === mainIncompleteItem.id,
    );
    assert.ok(unverified, "the incomplete record is shown as unverified");
    assert.equal(unverified.reason.code, "UNVERIFIED_MISSING_ATTRIBUTES");
    assert.equal(unverified.rank, null);
  });
});

describe("3. inferred values, invalid or unknown fields and Groq failure modes", () => {
  let inferredBatch;
  let inferredRow;

  it("requires explicit confirmation for an AI-inferred value before approval", async () => {
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "inferred.csv",
      bytes: csvBuffer([
        "Description,Qty,Condition",
        '"[INFERRED] SKF 6206-2RS NEW qty 4 pcs",4,NEW',
      ]),
      mime: "text/csv",
    });
    assert.equal(res.status, 201, res.text);
    inferredBatch = await pollBatch(holderAAccount.api, res.body.data.id);
    assert.equal(inferredBatch.status, "REVIEW");
    inferredRow = inferredBatch.rows[0];
    assert.equal(inferredRow.extractedData.boreMm, 25);
    assert.equal(inferredRow.extractedData.fieldBasis.boreMm, "inferred");
    assert.equal(inferredRow.validationStatus, "WARNINGS");
    assert.ok(inferredRow.validationWarnings.some((warning) => warning.includes("inferred by AI")));

    const path = `/api/inventory/imports/${inferredBatch.id}/rows/${inferredRow.id}/approve`;
    const refused = await holderAAccount.api(path, {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert.equal(refused.status, 422, refused.text);
    const details = JSON.stringify(refused.body.error.details ?? []);
    assert.ok(details.includes("boreMm"), details);
    const countBefore = await db.inventoryItem.count({
      where: { holderId: holderA.id, designation: "6206-2RS" },
    });
    assert.equal(countBefore, 0, "an unconfirmed inferred row is not saved");

    const confirmed = await holderAAccount.api(path, {
      method: "POST",
      body: JSON.stringify({ confirmInferred: true }),
    });
    assert.equal(confirmed.status, 200, confirmed.text);
    created.inventoryIds.push(confirmed.body.data.inventoryItem.id);
    assert.equal(confirmed.body.data.inventoryItem.boreMm, 25);
    assert.equal(confirmed.body.data.inventoryItem.outerDiameterMm, null);
    assert.equal(confirmed.body.data.inventoryItem.widthMm, null);

    const audit = await db.auditLog.findFirst({
      where: { action: "inventory.import.row.approved", entityId: inferredRow.id },
    });
    assert.equal(audit.metadata.confirmInferred, true);
    assert.equal(audit.metadata.aiAttributeProvenance.boreMm, "inferred");
  });

  it("keeps unknown fields null, blocks invalid rows and rejects rows without saving stock", async () => {
    const before = await db.inventoryItem.count({ where: { holderId: holderA.id } });
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "invalid-unknown.csv",
      bytes: csvBuffer([
        "Description,Qty",
        '"[INVALID] mystery part qty 2",2',
        '"[UNKNOWN] unlabelled spare",',
      ]),
      mime: "text/csv",
    });
    assert.equal(res.status, 201, res.text);
    const batch = await pollBatch(holderAAccount.api, res.body.data.id);
    assert.equal(batch.status, "REVIEW");
    assert.equal(batch.rows.length, 2);

    const invalidRow = batch.rows[0];
    assert.equal(invalidRow.validationStatus, "INVALID");
    assert.ok(invalidRow.validationErrors.some((message) => message.includes("Designation is missing")));
    assert.ok(invalidRow.validationErrors.some((message) => message.includes("Manufacturer is missing")));
    assert.ok(invalidRow.validationErrors.some((message) => message.includes("Condition is missing")));

    const unknownRow = batch.rows[1];
    assert.equal(unknownRow.validationStatus, "INVALID");
    const extracted = unknownRow.extractedData;
    for (const field of [
      "manufacturer",
      "designation",
      "manufacturerPartNumber",
      "category",
      "quantity",
      "unit",
      "condition",
      "boreMm",
      "outerDiameterMm",
      "widthMm",
      "binLocation",
      "additionalSpecifications",
    ]) {
      assert.equal(extracted[field], null, `${field} must stay null when unknown`);
    }
    assert.equal(extracted.fieldBasis.manufacturer, "unknown");
    assert.equal(extracted.fieldBasis.quantity, "unknown");

    const approvePath = `/api/inventory/imports/${batch.id}/rows/${unknownRow.id}/approve`;
    const approve = await holderAAccount.api(approvePath, {
      method: "POST",
      body: JSON.stringify({}),
    });
    assert.equal(approve.status, 422, approve.text);

    for (const row of batch.rows) {
      const rejected = await holderAAccount.api(
        `/api/inventory/imports/${batch.id}/rows/${row.id}/reject`,
        { method: "POST", body: JSON.stringify({ reason: "Not enough data" }) },
      );
      assert.equal(rejected.status, 200, rejected.text);
    }
    const afterCount = await db.inventoryItem.count({ where: { holderId: holderA.id } });
    assert.equal(afterCount, before, "invalid rows never create inventory");
  });

  it("marks a batch FAILED on malformed JSON and keeps raw rows inspectable", async () => {
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "bad-json.csv",
      bytes: csvBuffer(["Description,Qty", '"[BAD_JSON] SKF 6004-2RS NEW qty 1 pcs",1']),
      mime: "text/csv",
    });
    assert.equal(res.status, 201, res.text);
    const batch = await pollBatch(holderAAccount.api, res.body.data.id, {
      want: (status) => status === "FAILED",
    });
    assert.equal(batch.status, "FAILED");
    assert.ok(/malformed|validation|format/i.test(batch.errorMessage ?? ""), batch.errorMessage);
    assert.equal(batch.rows.length, 1);
    assert.equal(batch.rows[0].extractedData, null);
    assert.equal(batch.rows[0].validationStatus, "INVALID");
    assert.ok(batch.rows[0].validationErrors.length > 0);
    assert.ok(batch.rows[0].rawText.includes("SKF 6004-2RS"));

    const approve = await holderAAccount.api(
      `/api/inventory/imports/${batch.id}/rows/${batch.rows[0].id}/approve`,
      { method: "POST", body: JSON.stringify({}) },
    );
    assert.ok([409, 422].includes(approve.status), approve.text);

    const rejected = await holderAAccount.api(
      `/api/inventory/imports/${batch.id}/rows/${batch.rows[0].id}/reject`,
      { method: "POST", body: JSON.stringify({ reason: "Extraction failed" }) },
    );
    assert.equal(rejected.status, 200, rejected.text);
  });

  it("marks a batch FAILED on Groq rate limits without fabricating rows", async () => {
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "rate-limit.csv",
      bytes: csvBuffer(["Description,Qty", '"[RATE_LIMIT] SKF 6005-2RS NEW qty 1 pcs",1']),
      mime: "text/csv",
    });
    assert.equal(res.status, 201, res.text);
    const batch = await pollBatch(holderAAccount.api, res.body.data.id, {
      want: (status) => status === "FAILED",
    });
    assert.ok(/rate limit/i.test(batch.errorMessage ?? ""), batch.errorMessage);
    assert.equal(batch.rows[0].extractedData, null);
    assert.equal(batch.rows[0].validationStatus, "INVALID");
  });

  it("marks a batch FAILED on a Groq timeout without fabricating rows", async () => {
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "timeout.csv",
      bytes: csvBuffer(["Description,Qty", '"[TIMEOUT] SKF 6006-2RS NEW qty 1 pcs",1']),
      mime: "text/csv",
    });
    assert.equal(res.status, 201, res.text);
    const batch = await pollBatch(holderAAccount.api, res.body.data.id, {
      timeoutMs: 12000,
      want: (status) => status === "FAILED",
    });
    assert.ok(/timed out/i.test(batch.errorMessage ?? ""), batch.errorMessage);
    assert.equal(batch.rows[0].extractedData, null);
    assert.equal(batch.rows[0].validationStatus, "INVALID");
  });

  it("uses the configured model and JSON object response format on Groq calls", () => {
    assert.ok(mockRequests.length > 0, "the mock Groq server received calls");
    for (const request of mockRequests) {
      assert.equal(request.body.model, "mock-model");
      assert.deepEqual(request.body.response_format, { type: "json_object" });
      assert.equal(request.body.temperature, 0);
      assert.ok(String(request.headers.authorization).startsWith("Bearer "));
    }
  });
});

describe("4. XLSX, other layouts, duplicates, invalid files and transaction rollback", () => {
  it("uploads and extracts a valid XLSX with a title row and a cached formula result", async () => {
    const bytes = await buildXlsx((workbook) => {
      const sheet = workbook.addWorksheet("Stock");
      sheet.addRow(["Factory stock export"]);
      sheet.addRow(["Description", "Qty", "Condition", "Bin", "Calc"]);
      sheet.addRow(["SKF 6207-2RS NEW 35x72x17 qty 1 pcs", 1, "NEW", "C-01", null]);
      sheet.getCell("E3").value = { formula: "1+2", result: 3 };
    });
    const res = await uploadFile(holderAAccount.session.cookie, {
      filename: "layout.xlsx",
      bytes,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    assert.equal(res.status, 201, res.text);
    const batch = await pollBatch(holderAAccount.api, res.body.data.id);
    assert.equal(batch.status, "REVIEW", JSON.stringify(batch.errorMessage));
    assert.equal(batch.fileType, "xlsx");
    assert.equal(batch.headersDetected, true);
    assert.equal(batch.rows.length, 1);
    const row = batch.rows[0];
    assert.equal(row.rowNumber, 3);
    assert.equal(row.rawData.columns.Calc, 3, "cached formula result only");
    assert.equal(row.extractedData.designation, "6207-2RS");
    assert.equal(row.extractedData.manufacturer, "SKF");
    assert.equal(row.extractedData.boreMm, 35);
    assert.equal(row.extractedData.outerDiameterMm, 72);
    assert.equal(row.extractedData.widthMm, 17);

    const rejected = await holderAAccount.api(
      `/api/inventory/imports/${batch.id}/rows/${row.id}/reject`,
      { method: "POST", body: JSON.stringify({ reason: "Layout test fixture." }) },
    );
    assert.equal(rejected.status, 200, rejected.text);
  });

  it("handles semicolon CSV with a title row and CSV with no recognised headers", async () => {
    const semi = await uploadFile(holderAAccount.session.cookie, {
      filename: "semicolon.csv",
      bytes: csvBuffer([
        "Stock list 2026",
        "",
        "Designation;Qty;Condition;Brand",
        "6210-2RS;2;NEW;SKF",
      ]),
      mime: "text/csv",
    });
    assert.equal(semi.status, 201, semi.text);
    const semiBatch = await pollBatch(holderAAccount.api, semi.body.data.id);
    assert.equal(semiBatch.headersDetected, true);
    assert.equal(semiBatch.rows.length, 1);
    assert.equal(semiBatch.rows[0].rawData.columns.Designation, "6210-2RS");
    assert.equal(semiBatch.rows[0].rawData.columns.Qty, "2");
    assert.equal(semiBatch.rows[0].extractedData.manufacturer, "SKF");
    assert.equal(semiBatch.rows[0].extractedData.designation, "6210-2RS");
    assert.equal(semiBatch.rows[0].extractedData.quantity, 2);
    assert.equal(semiBatch.rows[0].extractedData.condition, "NEW");
    await holderAAccount.api(
      `/api/inventory/imports/${semiBatch.id}/rows/${semiBatch.rows[0].id}/reject`,
      { method: "POST", body: JSON.stringify({ reason: "Layout fixture." }) },
    );

    const noHeader = await uploadFile(holderAAccount.session.cookie, {
      filename: "no-header.csv",
      bytes: csvBuffer(["SKF 6208-2RS NEW qty 2 pcs 40x80x18"]),
      mime: "text/csv",
    });
    assert.equal(noHeader.status, 201, noHeader.text);
    const noHeaderBatch = await pollBatch(holderAAccount.api, noHeader.body.data.id);
    assert.equal(noHeaderBatch.headersDetected, false);
    assert.equal(noHeaderBatch.rows.length, 1);
    assert.equal(noHeaderBatch.rows[0].rawData.columns["Column 1"], "SKF 6208-2RS NEW qty 2 pcs 40x80x18");
    assert.equal(noHeaderBatch.rows[0].extractedData.designation, "6208-2RS");
    assert.equal(noHeaderBatch.rows[0].extractedData.manufacturer, "SKF");
    assert.equal(noHeaderBatch.rows[0].extractedData.boreMm, 40);
    await holderAAccount.api(
      `/api/inventory/imports/${noHeaderBatch.id}/rows/${noHeaderBatch.rows[0].id}/reject`,
      { method: "POST", body: JSON.stringify({ reason: "Layout fixture." }) },
    );
  });

  it("rejects the same file uploaded twice and flags duplicate rows inside one batch", async () => {
    const bytes = csvBuffer([
      "Description,Qty",
      '"SKF 6209-2RS NEW 45x85x19 qty 1 pcs",1',
    ]);
    const first = await uploadFile(holderAAccount.session.cookie, {
      filename: "duplicate-file.csv",
      bytes,
      mime: "text/csv",
    });
    assert.equal(first.status, 201, first.text);
    const batch = await pollBatch(holderAAccount.api, first.body.data.id);

    const second = await uploadFile(holderAAccount.session.cookie, {
      filename: "duplicate-file-renamed.csv",
      bytes,
      mime: "text/csv",
    });
    assert.equal(second.status, 409, second.text);
    assert.equal(second.body.error.code, "CONFLICT");
    assert.equal(second.body.error.details.batchId, batch.id);

    await holderAAccount.api(
      `/api/inventory/imports/${batch.id}/rows/${batch.rows[0].id}/reject`,
      { method: "POST", body: JSON.stringify({ reason: "Duplicate file fixture." }) },
    );

    const dupRows = await uploadFile(holderAAccount.session.cookie, {
      filename: "duplicate-rows.csv",
      bytes: csvBuffer([
        "Description,Qty",
        '"SKF 6211-2RS NEW 55x100x21 qty 2 pcs",2',
        '"SKF 6211-2RS NEW 55x100x21 qty 2 pcs",2',
      ]),
      mime: "text/csv",
    });
    assert.equal(dupRows.status, 201, dupRows.text);
    const dupBatch = await pollBatch(holderAAccount.api, dupRows.body.data.id);
    assert.equal(dupBatch.rows.length, 2);
    assert.ok(
      dupBatch.rows[1].validationErrors.some((message) => message.includes("Duplicate part in this import batch")),
    );
    assert.equal(dupBatch.rows[1].validationStatus, "INVALID");

    const blocked = await holderAAccount.api(
      `/api/inventory/imports/${dupBatch.id}/rows/${dupBatch.rows[1].id}/approve`,
      { method: "POST", body: JSON.stringify({}) },
    );
    assert.equal(blocked.status, 422, blocked.text);

    for (const row of dupBatch.rows) {
      const rejected = await holderAAccount.api(
        `/api/inventory/imports/${dupBatch.id}/rows/${row.id}/reject`,
        { method: "POST", body: JSON.stringify({ reason: "Duplicate row fixture." }) },
      );
      assert.equal(rejected.status, 200, rejected.text);
    }
  });

  it("rolls back the approval when the inventory unique constraint conflicts", async () => {
    const existing = await holderAAccount.api("/api/inventory", {
      method: "POST",
      body: JSON.stringify({
        designation: "6212-2RS",
        manufacturer: "SKF",
        condition: "NEW",
        recordedQuantity: 1,
        confirmedQuantity: 1,
        reservedQuantity: 0,
        boreMm: 60,
        outerDiameterMm: 110,
        widthMm: 22,
      }),
    });
    assert.equal(existing.status, 201, existing.text);
    created.inventoryIds.push(existing.body.data.id);

    const upload = await uploadFile(holderAAccount.session.cookie, {
      filename: "conflict.csv",
      bytes: csvBuffer([
        "Description,Qty",
        '"SKF 6212-2RS NEW 60x110x22 qty 3 pcs",3',
      ]),
      mime: "text/csv",
    });
    assert.equal(upload.status, 201, upload.text);
    const batch = await pollBatch(holderAAccount.api, upload.body.data.id);
    const row = batch.rows[0];
    assert.equal(row.validationStatus, "VALID");

    const beforeCount = await db.inventoryItem.count({
      where: { holderId: holderA.id, normalizedDesignation: "6212-2RS" },
    });
    const conflict = await holderAAccount.api(
      `/api/inventory/imports/${batch.id}/rows/${row.id}/approve`,
      { method: "POST", body: JSON.stringify({}) },
    );
    assert.equal(conflict.status, 409, conflict.text);
    assert.equal(conflict.body.error.code, "CONFLICT");

    const afterRow = await db.inventoryImportRow.findUnique({ where: { id: row.id } });
    assert.equal(afterRow.reviewStatus, "PENDING", "failed approval rolls the row status back");
    assert.equal(afterRow.inventoryItemId, null);
    const afterCount = await db.inventoryItem.count({
      where: { holderId: holderA.id, normalizedDesignation: "6212-2RS" },
    });
    assert.equal(afterCount, beforeCount, "no second inventory item was created");
    const approvals = await db.auditLog.count({
      where: { action: "inventory.import.row.approved", entityId: row.id },
    });
    assert.equal(approvals, 0, "no partial approval audit row was committed");

    await holderAAccount.api(
      `/api/inventory/imports/${batch.id}/rows/${row.id}/reject`,
      { method: "POST", body: JSON.stringify({ reason: "Duplicate of existing stock." }) },
    );
  });

  it("rejects unacceptable files and oversized uploads without creating batches", async () => {
    const before = await db.inventoryImportBatch.count({ where: { holderId: holderA.id } });
    const cookie = holderAAccount.session.cookie;

    const badExt = await uploadFile(cookie, {
      filename: "stock.txt",
      bytes: Buffer.from("Designation,Qty\n6205-2RS,1\n"),
      mime: "text/plain",
    });
    assert.equal(badExt.status, 415, badExt.text);

    const badMime = await uploadFile(cookie, {
      filename: "stock.csv",
      bytes: Buffer.from("Designation,Qty\n6205-2RS,1\n"),
      mime: "image/png",
    });
    assert.equal(badMime.status, 415, badMime.text);

    const empty = await uploadFile(cookie, {
      filename: "empty.csv",
      bytes: Buffer.alloc(0),
      mime: "text/csv",
    });
    assert.equal(empty.status, 422, empty.text);

    const corrupt = await uploadFile(cookie, {
      filename: "broken.xlsx",
      bytes: Buffer.from("this is not an excel workbook"),
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    assert.equal(corrupt.status, 422, corrupt.text);

    const headerOnly = await uploadFile(cookie, {
      filename: "header-only.csv",
      bytes: Buffer.from("Designation,Qty,Manufacturer\n"),
      mime: "text/csv",
    });
    assert.equal(headerOnly.status, 422, headerOnly.text);

    const tooManyLines = ["Designation,Qty,Manufacturer"];
    for (let i = 0; i < 205; i += 1) tooManyLines.push(`6205-${i},1,SKF`);
    const tooMany = await uploadFile(cookie, {
      filename: "too-many.csv",
      bytes: csvBuffer(tooManyLines),
      mime: "text/csv",
    });
    assert.equal(tooMany.status, 422, tooMany.text);

    const oversized = await uploadFile(cookie, {
      filename: "huge.csv",
      bytes: Buffer.alloc(6.5 * 1024 * 1024, 0x61),
      mime: "text/csv",
    });
    assert.equal(oversized.status, 413, oversized.text);

    const after = await db.inventoryImportBatch.count({ where: { holderId: holderA.id } });
    assert.equal(after, before, "rejected files create no import batch");
  });
});
