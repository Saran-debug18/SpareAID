# Excel/CSV inventory import with Groq extraction and human review

## What it does

An authenticated **HOLDER** can upload an `.xlsx` or `.csv` stock list for its
own holder. The server parses the file, keeps the original row number and raw
cell values, sends rows to Groq in small chunks, validates every model response
with a strict server-side schema, and opens a review table. Nothing becomes
inventory until the holder approves that row.

MA-1.2 matching logic is unchanged. Groq only interprets messy row text. It
cannot assign tiers, decide engineering compatibility or publish records.

## Configuration

Server-only environment variables (never prefix with `NEXT_PUBLIC_`):

| Variable | Purpose | Default |
| --- | --- | --- |
| `GROQ_API_KEY` | Groq API key. Missing key returns a clear 503 configuration error on upload. | required |
| `GROQ_MODEL` | Model name, read at runtime so it can change without code edits. Use a model available in your Groq account. The current smoke test used `openai/gpt-oss-120b`. | required |
| `GROQ_API_BASE_URL` | Optional. Tests point this at a local mock server. | `https://api.groq.com/openai/v1` |
| `GROQ_TIMEOUT_MS` | Optional request timeout, 500 to 120000 ms. | `30000` |
| `INVENTORY_IMPORT_MAX_MB` | Optional upload size limit. | `5` |
| `INVENTORY_IMPORT_MAX_ROWS` | Optional data-row limit per file. | `200` |
| `INVENTORY_IMPORT_CHUNK_SIZE` | Optional rows per Groq request (max 25). | `10` |

The API key is never logged, returned in an API response or sent to the browser.
`llama-3.3-70b-versatile` was retired on the test account; the live smoke test
used `openai/gpt-oss-120b` with JSON object output.

## Database

Migration `20261216150000_inventory_import` is additive and preserves existing
rows.

- `InventoryImportBatch`: holder, uploading user, original filename, file type,
  file size, SHA-256 hash, status (`UPLOADED`, `PROCESSING`, `REVIEW`,
  `COMPLETED`, `FAILED`), header flag, row counts, Groq model, error message and
  timestamps.
- `InventoryImportRow`: batch, original spreadsheet row number, raw data JSON,
  raw text, extracted data JSON (values, AI provenance, current provenance,
  confidence, warnings, edited fields), validation status/errors/warnings,
  review status, reviewer, review timestamp, rejection reason and optional
  created inventory item reference.

Approved rows link to the existing `InventoryItem` table. No parallel inventory
table exists. `InventoryItem` storage and the `inventory.created` audit row go
through the shared `createInventoryItem` service used by `POST /api/inventory`.

## API routes

All import routes require a signed-in HOLDER with a linked holder. Identity and
holder come from the session; `holderId` or `holderCode` in a form or body is
never trusted. Another holder's batch returns 403.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/inventory/imports` | Import history for the session holder. |
| `POST` | `/api/inventory/imports` | Upload multipart `file` (`.xlsx` or `.csv`). Returns 201 with the batch. |
| `GET` | `/api/inventory/imports/[id]` | Batch status, parsed rows, extracted fields, validation and review state. |
| `PATCH` | `/api/inventory/imports/[id]/rows/[rowId]` | Edit extracted fields of a pending row. |
| `POST` | `/api/inventory/imports/[id]/rows/[rowId]/approve` | Approve a row, optionally `{ confirmInferred: true }`. Creates inventory in one transaction. |
| `POST` | `/api/inventory/imports/[id]/rows/[rowId]/reject` | Reject a row with optional `{ reason }`. |

Request bodies for import routes are limited to 64 KB. Uploads enforce
`content-length`, file size, extension, MIME type, row count and parse errors
before a batch is created. A missing file, empty file, corrupt workbook or
header-only file returns 4xx and leaves no batch.

## Parsing and layouts

- **XLSX:** `exceljs` reads values. Formula cells use the cached result or null;
  formulas and macros are never executed. The first non-empty worksheet is used.
- **CSV:** `csv-parse` with UTF-8 checking. Delimiters `,`, `;` and tab are
  detected over the first non-empty lines. Quoted fields, blank rows and
  inconsistent column counts are handled.
- **Headers:** up to the first 20 non-empty rows are scanned for known aliases
  for description, designation/part number, manufacturer, quantity, unit,
  condition, dimensions, manufacturer part number, bin and specifications.
  Header rows below title rows are found. Unknown headers stay as raw columns.
  Duplicate headers get unique keys. If no recognised header exists, raw columns
  are labelled `Column 1`, `Column 2`, … and marked `headersDetected: false`,
  then sent to AI extraction with a warning.
- Blank rows are skipped but spreadsheet row numbers are kept. Duplicate raw
  rows get a warning. Every raw cell value is stored in `rawData`; raw text is
  stored in `rawText`.

## Groq extraction and validation

The client calls the official Groq OpenAI-compatible chat completions endpoint
with `response_format: { type: "json_object" }`. The response is parsed as JSON
directly (no repair) and checked by `groqExtractionResponseSchema` in
`src/lib/groq/schema.ts`. Extra keys, missing rows, duplicate rowIds, wrong
types, or a non-null value marked `unknown` reject the whole chunk.

Each extracted field has a provenance marker: `stated`, `inferred` or `unknown`.
Unknown values must be `null`. The prompt forbids inventing manufacturers,
designations, dimensions or cross-references, forbids deriving OD/width from a
designation, and forbids compatibility/tier decisions. The server does not
trust the model to be complete: missing designation, manufacturer, condition or
quantity blocks approval; inferred non-null fields need `confirmInferred: true`
or a holder edit (which marks the field `human`). Warnings cover low confidence,
inferred fields, missing dimensions and zero quantity.

Groq failures are explicit: malformed JSON/schema, timeout, HTTP 429 and other
HTTP errors mark the batch `FAILED` with a safe message; affected rows show
`INVALID` and keep raw data. No extraction is fabricated. Rows already extracted
before a failure stay inspectable.

## Review workflow and inventory

1. Upload returns 201 immediately after parsing and batch/row creation.
2. Extraction runs in the background in small Groq chunks; the review screen
   polls the batch status.
3. Batch moves to `REVIEW` or `FAILED`.
4. The holder reviews each row: original row number and raw cells, extracted
   fields, confidence, provenance badges, errors and warnings.
5. Edits save to the row and update validation. Cross-row duplicate parts (same
   designation, manufacturer and condition) keep later rows invalid.
6. Approval runs one Prisma transaction: re-check row/ownership/validation and
   inferred confirmation, create the `InventoryItem` through
   `createInventoryItem`, update the row as `APPROVED` with reviewer and item id,
   write approval and inventory audit rows, and refresh batch status. Any failure
   rolls back the whole transaction.
7. Rejected rows keep raw and extracted data and stay visible. The batch becomes
   `COMPLETED` when no rows are pending.

Approved rows set `recordedQuantity` and `confirmedQuantity` to the approved
quantity, `reservedQuantity = 0`, and leave `lastVerifiedAt` null. They appear in
the existing inventory API and MA-1.2 matching as holder-reported stock marked
stale / not physically checked. Missing dimensions remain null, so MA-1.2 keeps
the record unverified instead of making it a T1 match. Attribute provenance is
kept on the row and in audit metadata.

## Tests

- `npm run test:import-unit` — parser, Groq client (mocked fetch), validation.
- `npm run test:groq:live` — one small real Groq API smoke test; skipped when the
  key is absent.
- `npm run test:api:import` — live server + Supabase PostgreSQL + Supabase Auth,
  with a local mock Groq server on `127.0.0.1:4010`. Start the app server first:
  ```
  GROQ_API_BASE_URL=http://127.0.0.1:4010/openai/v1 \
  GROQ_API_KEY=mock-groq-key-not-real \
  GROQ_MODEL=mock-model \
  GROQ_TIMEOUT_MS=1200 \
  npm run dev
  ```
  Then run `TEST_BASE_URL=http://127.0.0.1:3000 npm run test:api:import`.
- `node scripts/smoke-groq-import.mjs` — real end-to-end upload → extraction →
  approval → inventory → matching smoke test against the running app with real
  Groq settings. Clean up is automatic.

## Limitations

- Background extraction runs inside the Node server process. A serverless
  deployment would need a queue or worker; the batch stays `PROCESSING` if the
  process stops mid-run.
- No live progress streaming; the UI polls.
- Imported stock is holder-reported and not physically verified by the import.
- Category and additional specifications are kept on the import row and audit
  metadata, not added to the existing inventory schema.
- No automatic retry or resume for a failed batch; upload the corrected file
  again. A failed batch does not block re-uploading the same file hash, but a
  completed/review batch with the same hash returns 409.
- No UI for deleting batches or bulk actions; each row is reviewed separately.
- Groq model availability changes; update `GROQ_MODEL` when a provider retires a
  model.
