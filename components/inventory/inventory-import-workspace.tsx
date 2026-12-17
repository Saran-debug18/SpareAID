"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileSpreadsheet, RefreshCw, UploadCloud } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { EmptyState, DemoNote } from "@/components/app/empty-state";
import { Panel } from "@/components/app/panel";
import { StatusPill, type PillTone } from "@/components/app/status-pill";
import { ImportReviewRow } from "@/components/inventory/import-review-row";
import { formatDate } from "@/components/inventory/types";
import type {
  ImportBatchDetailDto,
  ImportBatchStatus,
  ImportBatchSummaryDto,
} from "~/lib/import/dto";

const statusLabel: Record<ImportBatchStatus, string> = {
  UPLOADED: "Uploaded",
  PROCESSING: "Extracting",
  REVIEW: "Needs review",
  COMPLETED: "Completed",
  FAILED: "Failed",
};

function statusTone(status: ImportBatchStatus): PillTone {
  switch (status) {
    case "REVIEW":
      return "pending";
    case "COMPLETED":
      return "positive";
    case "FAILED":
      return "negative";
    case "PROCESSING":
      return "solid";
    default:
      return "muted";
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function summaryFromDetail(detail: ImportBatchDetailDto): ImportBatchSummaryDto {
  const { rows: _rows, ...summary } = detail;
  void _rows;
  return summary;
}

function upsertBatch(
  batches: ImportBatchSummaryDto[],
  summary: ImportBatchSummaryDto,
): ImportBatchSummaryDto[] {
  const exists = batches.some((batch) => batch.id === summary.id);
  const next = exists
    ? batches.map((batch) => (batch.id === summary.id ? summary : batch))
    : [summary, ...batches];
  return next.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

type UploadResult = { status: number; body: Record<string, unknown> | null };

function uploadWithProgress(
  file: File,
  onProgress: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/inventory/imports");
    xhr.responseType = "text";

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      let body: Record<string, unknown> | null = null;
      try {
        body = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : null;
      } catch {
        body = null;
      }
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => resolve({ status: 0, body: null });

    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

export function InventoryImportWorkspace({
  initialBatches,
  initialError,
}: {
  initialBatches: ImportBatchSummaryDto[];
  initialError: string | null;
}) {
  const [batches, setBatches] = useState<ImportBatchSummaryDto[]>(initialBatches);
  const [historyError, setHistoryError] = useState<string | null>(initialError);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialBatches[0]?.id ?? null,
  );
  const [detail, setDetail] = useState<ImportBatchDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBatches = useCallback(async () => {
    try {
      const response = await fetch("/api/inventory/imports", { cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (response.ok && body && Array.isArray(body.data)) {
        setBatches(body.data as ImportBatchSummaryDto[]);
        setHistoryError(null);
      } else {
        setHistoryError(body?.error?.message ?? "Import history could not be loaded.");
      }
    } catch {
      setHistoryError("The import API could not be reached.");
    }
  }, []);

  const refreshDetail = useCallback(async (id: string) => {
    try {
      const response = await fetch(`/api/inventory/imports/${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.data) {
        const data = body.data as ImportBatchDetailDto;
        setDetail(data);
        setBatches((prev) => upsertBatch(prev, summaryFromDetail(data)));
        setDetailError(null);
      } else {
        setDetailError(body?.error?.message ?? "The import batch could not be loaded.");
      }
    } catch {
      setDetailError("The import API could not be reached.");
    }
  }, []);

  // Load the selected batch and poll while AI extraction is still running.
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setDetailLoading(true);
    setDetailError(null);

    async function load() {
      try {
        const response = await fetch(
          `/api/inventory/imports/${encodeURIComponent(selectedId!)}`,
          { cache: "no-store" },
        );
        const body = await response.json().catch(() => null);
        if (cancelled) return;

        if (!response.ok || !body?.data) {
          setDetail(null);
          setDetailLoading(false);
          setDetailError(body?.error?.message ?? "The import batch could not be loaded.");
          return;
        }

        const data = body.data as ImportBatchDetailDto;
        setDetail(data);
        setDetailLoading(false);
        setBatches((prev) => upsertBatch(prev, summaryFromDetail(data)));

        if (data.status === "UPLOADED" || data.status === "PROCESSING") {
          timer = setTimeout(() => void load(), 900);
        }
      } catch {
        if (cancelled) return;
        setDetailLoading(false);
        setDetailError("The import API could not be reached.");
      }
    }

    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [selectedId]);

  async function handleUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setUploadError("Choose an .xlsx or .csv file first.");
      return;
    }

    setUploading(true);
    setUploadPercent(0);
    setUploadError(null);
    setUploadNote(null);

    const result = await uploadWithProgress(file, (percent) => setUploadPercent(percent));
    setUploading(false);

    const error = (result.body?.error ?? null) as
      | { message?: string; details?: { batchId?: string } }
      | null;
    const data = (result.body?.data ?? null) as ImportBatchSummaryDto | null;

    if (result.status === 201 && data) {
      setUploadPercent(100);
      setBatches((prev) => upsertBatch(prev, data));
      setSelectedId(data.id);
      setUploadNote(
        `Uploaded ${data.originalFilename}. ${data.totalRows} row${data.totalRows === 1 ? "" : "s"} queued for AI extraction.`,
      );
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (result.status === 0) {
      setUploadPercent(null);
      setUploadError("The server could not be reached. Nothing was uploaded.");
      return;
    }

    if (result.status === 409 && error?.details?.batchId) {
      setSelectedId(error.details.batchId);
    }
    setUploadError(error?.message ?? `The upload failed with HTTP ${result.status}. Nothing was saved.`);
    setUploadPercent(null);
  }

  async function handleRowChanged() {
    if (!selectedId) return;
    await Promise.all([refreshDetail(selectedId), loadBatches()]);
  }

  async function handleRetryBatch(batchId: string) {
    setRetrying(true);
    setRetryError(null);
    try {
      const response = await fetch(
        `/api/inventory/imports/${encodeURIComponent(batchId)}/retry`,
        { method: "POST" },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.data) {
        setRetryError(
          body?.error?.message ?? "Could not retry AI extraction for this batch.",
        );
        return;
      }
      const nextSummary = body.data as ImportBatchSummaryDto;
      setBatches((prev) => upsertBatch(prev, nextSummary));
      setDetail((prev) =>
        prev && prev.id === batchId ? { ...prev, ...nextSummary } : prev,
      );
      await refreshDetail(batchId);
    } catch {
      setRetryError("Could not reach the import retry API.");
    } finally {
      setRetrying(false);
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleUpload}>
        <Panel
          title="Upload inventory file"
          meta="Excel .xlsx or CSV .csv · parsed on the server · AI extraction runs in the background"
          action={
            <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              Human review required
            </span>
          }
        >
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <div>
              <label
                htmlFor="inventory-import-file"
                className="flex cursor-pointer flex-col items-center justify-center border border-dashed border-charcoal/35 bg-ivory/40 px-4 py-6 text-center transition-colors hover:border-charcoal/60"
              >
                <FileSpreadsheet aria-hidden="true" className="h-6 w-6 text-charcoal/55" strokeWidth={1.5} />
                <span className="mt-2 font-mono text-[10px] uppercase tracking-label text-charcoal">
                  {file ? file.name : "Select an .xlsx or .csv file"}
                </span>
                <span className="mt-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
                  {file
                    ? `${formatBytes(file.size)} · ready to upload`
                    : "The server checks extension, MIME type, file size and structure. Formulas are never run."}
                </span>
                <input
                  ref={fileInputRef}
                  id="inventory-import-file"
                  type="file"
                  accept=".xlsx,.csv"
                  className="sr-only"
                  onChange={(event) => {
                    setFile(event.target.files?.[0] ?? null);
                    setUploadError(null);
                    setUploadNote(null);
                  }}
                />
              </label>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={uploading || !file}
                  className={`${btn.solid} px-3 py-2 text-[9px]`}
                >
                  <UploadCloud aria-hidden="true" className="h-3.5 w-3.5" />
                  {uploading ? "Uploading" : "Upload and extract"}
                </button>
                {file ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    disabled={uploading}
                    className={`${btn.outline} px-3 py-2 text-[9px]`}
                  >
                    Clear file
                  </button>
                ) : null}
              </div>

              {uploading || uploadPercent !== null ? (
                <div className="mt-3">
                  <div className="flex items-center justify-between font-mono text-[8px] uppercase tracking-label text-charcoal/50">
                    <span>{uploading ? "Uploading file" : "Upload complete"}</span>
                    <span>{uploadPercent ?? 0}%</span>
                  </div>
                  <div className="mt-1.5 h-2 border border-charcoal/20 bg-white">
                    <div
                      className="h-full bg-safety transition-[width] duration-200"
                      style={{ width: `${Math.max(0, Math.min(100, uploadPercent ?? 0))}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {uploadError ? (
                <p role="alert" className="mt-3 border border-safety-ink/50 bg-safety/[0.08] px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/75">
                  {uploadError}
                </p>
              ) : null}
              {uploadNote ? (
                <p role="status" className="mt-3 border border-charcoal/20 bg-white px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/65">
                  {uploadNote}
                </p>
              ) : null}
            </div>

            <div className="border border-charcoal/15 bg-ivory/35 px-4 py-3.5">
              <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/55">
                How this import works
              </p>
              <ol className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-charcoal/65">
                <li><span className="font-mono text-[9px] text-charcoal/40">01</span> The file is checked and parsed. Raw cells and row numbers are kept.</li>
                <li><span className="font-mono text-[9px] text-charcoal/40">02</span> Groq reads messy descriptions in small chunks. Unknown values stay empty.</li>
                <li><span className="font-mono text-[9px] text-charcoal/40">03</span> Server checks flag missing fields, inferred values, duplicates and low confidence.</li>
                <li><span className="font-mono text-[9px] text-charcoal/40">04</span> You edit, confirm, approve or reject each row in the review table.</li>
                <li><span className="font-mono text-[9px] text-charcoal/40">05</span> Only approved rows become inventory records. AI never ranks or matches parts.</li>
              </ol>
            </div>
          </div>
        </Panel>
      </form>

      <DemoNote tone="accent">
        Approved rows are saved as holder-reported stock. They are recorded and
        confirmed for availability, but not marked physically checked until a
        person counts them. MA-1.2 marks them stale and still applies its own
        matching rules. Inferred AI values need an explicit confirmation or edit.
      </DemoNote>

      {selectedId ? (
        <Panel
          title={detail ? `Import batch · ${detail.originalFilename}` : "Import batch"}
          meta={
            detail
              ? `${detail.fileType.toUpperCase()} · ${formatBytes(detail.fileSize)} · uploaded by ${detail.uploadedBy.name} · ${formatDate(detail.createdAt)}`
              : "Loading the selected batch"
          }
          bodyClassName="p-0"
          action={
            detail ? (
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={statusTone(detail.status)}>{statusLabel[detail.status]}</StatusPill>
                {detail.status === "FAILED" || detail.stale ? (
                  <button
                    type="button"
                    disabled={retrying}
                    onClick={() => void handleRetryBatch(detail.id)}
                    className={`${btn.dark} px-2.5 py-1.5 text-[9px] disabled:opacity-40`}
                  >
                    <RefreshCw aria-hidden="true" className="h-3 w-3" />
                    {retrying ? "Retrying…" : "Retry extraction"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void refreshDetail(detail.id)}
                  className={`${btn.outline} px-2.5 py-1.5 text-[9px]`}
                >
                  <RefreshCw aria-hidden="true" className="h-3 w-3" />
                  Refresh
                </button>
              </div>
            ) : null
          }
        >
          {detailLoading && !detail ? (
            <p className="px-4 py-8 text-center font-mono text-[9px] uppercase tracking-label text-charcoal/45 sm:px-5">
              Loading batch…
            </p>
          ) : detailError ? (
            <p role="alert" className="m-4 border border-safety-ink/50 bg-safety/[0.08] px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/75">
              {detailError}
            </p>
          ) : detail ? (
            <>
              <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/55">
                    {detail.status === "UPLOADED" && "File uploaded. Processing is about to start."}
                    {detail.status === "PROCESSING" &&
                      `AI extraction in progress: ${detail.processedRows} of ${detail.totalRows} rows processed.`}
                    {detail.status === "REVIEW" &&
                      "Extraction complete. Review each row before anything enters inventory."}
                    {detail.status === "COMPLETED" &&
                      "All rows are reviewed. Approved rows are in inventory; rejected rows stay here for inspection."}
                    {detail.status === "FAILED" &&
                      "AI extraction failed. No rows were fabricated; raw rows and any completed extractions stay available."}
                  </p>
                  <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                    {detail.counts.approved} approved · {detail.counts.rejected} rejected · {detail.counts.pending} pending
                  </span>
                </div>
                <div className="mt-2 h-2 border border-charcoal/20 bg-white">
                  <div
                    className={`h-full transition-[width] duration-300 ${
                      detail.status === "FAILED" ? "bg-charcoal" : "bg-safety"
                    }`}
                    style={{
                      width: `${
                        detail.totalRows > 0
                          ? Math.min(
                              100,
                              detail.status === "REVIEW" || detail.status === "COMPLETED"
                                ? 100
                                : Math.round((detail.processedRows / detail.totalRows) * 100),
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
                {detail.errorMessage ? (
                  <p role="alert" className="mt-2.5 border border-charcoal bg-charcoal px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-ivory">
                    {detail.errorMessage}
                  </p>
                ) : null}
                {retryError ? (
                  <p role="alert" className="mt-2.5 border border-safety-ink/60 bg-safety/[0.08] px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-safety-ink">
                    {retryError}
                  </p>
                ) : null}
                {!detail.headersDetected ? (
                  <p className="mt-2.5 border border-safety-ink/40 bg-safety/[0.06] px-3 py-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/65">
                    No recognised header row was found. Raw columns are labelled Column 1, Column 2, and so on. Check extracted fields carefully.
                  </p>
                ) : null}
                <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 border-t border-charcoal/10 pt-2.5">
                  {[
                    { label: "Rows", value: String(detail.totalRows) },
                    { label: "Valid", value: String(detail.counts.valid) },
                    { label: "Warnings", value: String(detail.counts.warnings) },
                    { label: "Invalid", value: String(detail.counts.invalid) },
                    { label: "Model", value: detail.groqModel ?? "—" },
                  ].map((item) => (
                    <div key={item.label}>
                      <dt className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">{item.label}</dt>
                      <dd className="mt-0.5 font-mono text-[10px] uppercase tracking-label text-charcoal/70">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              {detail.rows.length === 0 ? (
                <div className="p-4 sm:p-5">
                  <EmptyState title="No rows in this batch" copy="This batch has no parsed rows. Upload a file with a header and at least one data row." />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] border-collapse text-left">
                    <caption className="sr-only">
                      Parsed and extracted rows for {detail.originalFilename}. Original row, raw cells, extracted fields, confidence, validation checks and review actions.
                    </caption>
                    <thead>
                      <tr className="border-b border-charcoal/20 bg-ivory/70">
                        {["Row", "Original spreadsheet row", "Extracted fields", "Confidence, validation and review", "Action"].map((heading, index) => (
                          <th
                            key={heading}
                            scope="col"
                            className={`whitespace-nowrap px-4 py-2.5 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/50 ${
                              index === 0 ? "pl-5" : ""
                            } ${index === 4 ? "pr-5 text-right" : ""}`}
                          >
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {detail.rows.map((row) => (
                        <ImportReviewRow
                          key={`${row.id}:${row.updatedAt}`}
                          row={row}
                          batchStatus={detail.status}
                          onChanged={handleRowChanged}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </Panel>
      ) : null}

      <Panel
        title="Import history"
        meta="Your holder's batches only · newest first"
        bodyClassName="p-0"
        action={
          <button
            type="button"
            onClick={() => void loadBatches()}
            className={`${btn.outline} px-2.5 py-1.5 text-[9px]`}
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            Reload
          </button>
        }
      >
        {historyError ? (
          <p role="alert" className="m-4 border border-safety-ink/50 bg-safety/[0.08] px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/75">
            {historyError}
          </p>
        ) : batches.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              title="No imports yet"
              copy="Upload an Excel or CSV stock list. The batch and its review rows appear here, and only approved rows enter your inventory."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <caption className="sr-only">Inventory import history for your holder.</caption>
              <thead>
                <tr className="border-b border-charcoal/20 bg-ivory/60">
                  {["File", "Status", "Rows", "Uploaded", "Action"].map((heading, index) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`whitespace-nowrap px-4 py-2.5 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/50 ${
                        index === 0 ? "pl-5" : ""
                      } ${index === 4 ? "pr-5 text-right" : ""}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/10">
                {batches.map((batch) => {
                  const selected = batch.id === selectedId;
                  return (
                    <tr key={batch.id} className={selected ? "bg-ivory/70" : "transition-colors hover:bg-ivory/40"}>
                      <td className="px-4 py-3 pl-5">
                        <p className="truncate font-mono text-[10px] uppercase tracking-label text-charcoal">
                          {batch.originalFilename}
                        </p>
                        <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                          {batch.fileType.toUpperCase()} · {formatBytes(batch.fileSize)} · {batch.uploadedBy.name}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusPill tone={statusTone(batch.status)}>{statusLabel[batch.status]}</StatusPill>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[10px] tabular-nums text-charcoal/70">
                        {batch.counts.approved}/{batch.counts.total} approved
                        <span className="mt-1 block text-[8px] uppercase tracking-label text-charcoal/40">
                          {batch.counts.rejected} rejected · {batch.counts.invalid} invalid
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[9px] uppercase tracking-label text-charcoal/55">
                        {formatDate(batch.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 pr-5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedId(batch.id)}
                          aria-pressed={selected}
                          className={`${selected ? btn.solid : btn.outline} px-2.5 py-1.5 text-[9px]`}
                        >
                          {selected ? "Open" : batch.counts.pending > 0 ? "Review" : "View"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
