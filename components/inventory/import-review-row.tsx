"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Save, TriangleAlert, X } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { StatusPill } from "@/components/app/status-pill";
import { conditionLabel, formatDate, type PartCondition } from "@/components/inventory/types";
import { sendJson } from "~/lib/client-api";
import {
  extractionFieldLabels,
  extractionFields,
  type ExtractionField,
  type StoredExtractedData,
} from "~/lib/groq/schema";
import type {
  ImportBatchStatus,
  ImportRowDto,
} from "~/lib/import/dto";

const inputClass =
  "w-full border border-charcoal/25 bg-white px-2.5 py-1.5 font-mono text-[11px] text-charcoal placeholder:text-charcoal/30 focus:border-charcoal focus:outline-none disabled:bg-charcoal/[0.04] disabled:text-charcoal/55";
const labelClass =
  "flex flex-wrap items-center justify-between gap-1 font-mono text-[8px] uppercase tracking-label text-charcoal/50";

type Draft = Record<ExtractionField, string>;

function draftFrom(extracted: StoredExtractedData | null): Draft {
  const draft = {} as Draft;
  for (const field of extractionFields) {
    const value = extracted ? extracted[field] : null;
    draft[field] = value === null || value === undefined ? "" : String(value);
  }
  return draft;
}

function rawColumns(rawData: unknown): { key: string; value: string }[] {
  if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) return [];
  const columns = (rawData as Record<string, unknown>).columns;
  if (!columns || typeof columns !== "object" || Array.isArray(columns)) return [];
  return Object.entries(columns as Record<string, unknown>).map(([key, value]) => ({
    key,
    value: value === null || value === undefined ? "" : String(value),
  }));
}

function basisPill(basis: string) {
  switch (basis) {
    case "stated":
      return <StatusPill tone="positive">Stated</StatusPill>;
    case "inferred":
      return <StatusPill tone="solid">Inferred</StatusPill>;
    case "human":
      return <StatusPill tone="neutral">Holder edited</StatusPill>;
    default:
      return <StatusPill tone="muted">Unknown</StatusPill>;
  }
}

function parseOptionalInt(
  text: string,
  label: string,
  min: number,
  max: number,
): { ok: true; value: number | null } | { ok: false; message: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, message: `${label} must be a whole number or empty.` };
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min || value > max) {
    return {
      ok: false,
      message: `${label} must be a whole number from ${min} to ${max}, or empty.`,
    };
  }
  return { ok: true, value };
}

function buildPatch(draft: Draft): { patch: Record<string, unknown> } | { error: string } {
  const quantity = parseOptionalInt(draft.quantity, "Quantity", 0, 1_000_000);
  if (!quantity.ok) return { error: quantity.message };
  const bore = parseOptionalInt(draft.boreMm, "Bore", 1, 5000);
  if (!bore.ok) return { error: bore.message };
  const od = parseOptionalInt(draft.outerDiameterMm, "Outer diameter", 1, 5000);
  if (!od.ok) return { error: od.message };
  const width = parseOptionalInt(draft.widthMm, "Width", 1, 5000);
  if (!width.ok) return { error: width.message };

  const text = (field: ExtractionField) => {
    const value = draft[field].trim();
    return value.length > 0 ? value : null;
  };

  return {
    patch: {
      partDescription: text("partDescription"),
      manufacturer: text("manufacturer"),
      designation: text("designation"),
      manufacturerPartNumber: text("manufacturerPartNumber"),
      category: text("category"),
      quantity: quantity.value,
      unit: text("unit"),
      condition: draft.condition ? draft.condition : null,
      boreMm: bore.value,
      outerDiameterMm: od.value,
      widthMm: width.value,
      binLocation: text("binLocation"),
      additionalSpecifications: text("additionalSpecifications"),
    },
  };
}

function valueOrDash(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function FieldLabel({
  field,
  extracted,
  htmlFor,
}: {
  field: ExtractionField;
  extracted: StoredExtractedData | null;
  htmlFor?: string;
}) {
  if (!extracted) return <span className={labelClass}>{extractionFieldLabels[field]}</span>;
  const confidence = extracted.fieldConfidence[field];
  return (
    <label htmlFor={htmlFor} className={labelClass}>
      <span>
        {extractionFieldLabels[field]}
        {typeof confidence === "number" ? (
          <span className="ml-1.5 text-charcoal/35">{Math.round(confidence * 100)}%</span>
        ) : null}
      </span>
      {basisPill(extracted.fieldBasis[field])}
    </label>
  );
}

export function ImportReviewRow({
  row,
  batchStatus,
  onChanged,
}: {
  row: ImportRowDto;
  batchStatus: ImportBatchStatus;
  onChanged: () => void | Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(row.extractedData));
  const [confirmInferred, setConfirmInferred] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState<"save" | "approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const extracted = row.extractedData;
  const baseDraft = useMemo(() => draftFrom(extracted), [extracted]);

  useEffect(() => {
    setDraft(draftFrom(row.extractedData));
    setConfirmInferred(false);
    setError(null);
    setNote(null);
  }, [row.id, row.updatedAt, row.extractedData]);

  const dirty = useMemo(
    () => extractionFields.some((field) => draft[field] !== baseDraft[field]),
    [draft, baseDraft],
  );

  const inferredFields = useMemo(() => {
    if (!extracted) return [] as ExtractionField[];
    return extractionFields.filter(
      (field) =>
        extracted[field] !== null && extracted.fieldBasis[field] === "inferred",
    );
  }, [extracted]);

  const canReview =
    row.reviewStatus === "PENDING" &&
    extracted !== null &&
    batchStatus !== "UPLOADED" &&
    batchStatus !== "PROCESSING";
  const canEdit = canReview;
  const canApprove = canReview && row.validationErrors.length === 0;

  const rawCols = useMemo(() => rawColumns(row.rawData), [row.rawData]);

  async function saveRow(): Promise<ImportRowDto | null> {
    const built = buildPatch(draft);
    if ("error" in built) {
      setError(built.error);
      return null;
    }
    setBusy("save");
    setError(null);
    setNote(null);
    const result = await sendJson<ImportRowDto>(
      `/api/inventory/imports/${encodeURIComponent(row.batchId)}/rows/${encodeURIComponent(row.id)}`,
      "PATCH",
      built.patch,
    );
    if (!result.ok) {
      setBusy(null);
      setError(result.message);
      return null;
    }
    setBusy(null);
    setDraft(draftFrom(result.data.extractedData));
    setNote(
      result.data.validationErrors.length > 0
        ? "Changes saved. Validation errors remain; fix them before approval."
        : "Changes saved. Review the checks, then approve or reject.",
    );
    await onChanged();
    return result.data;
  }

  async function handleApprove() {
    if (inferredFields.length > 0 && !confirmInferred) {
      setError(
        "AI inferred some values on this row. Tick the confirmation box or edit those fields before approval.",
      );
      return;
    }

    if (dirty) {
      const saved = await saveRow();
      if (!saved) return;
      if (saved.validationErrors.length > 0) {
        setError("Fix the remaining validation errors before approval.");
        return;
      }
    }

    setBusy("approve");
    setError(null);
    setNote(null);
    const result = await sendJson<{ row: ImportRowDto; inventoryItem: { designation: string } }>(
      `/api/inventory/imports/${encodeURIComponent(row.batchId)}/rows/${encodeURIComponent(row.id)}/approve`,
      "POST",
      { confirmInferred: confirmInferred ? true : undefined },
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setNote(
      `Approved. Saved to inventory as ${result.data.inventoryItem.designation}. It is marked recorded and not yet physically checked.`,
    );
    await onChanged();
  }

  async function handleReject() {
    setBusy("reject");
    setError(null);
    setNote(null);
    const result = await sendJson<ImportRowDto>(
      `/api/inventory/imports/${encodeURIComponent(row.batchId)}/rows/${encodeURIComponent(row.id)}/reject`,
      "POST",
      { reason: rejectReason.trim() || undefined },
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setNote("Rejected. The row and its raw data stay available for inspection.");
    await onChanged();
  }

  const confidencePct = extracted ? Math.round(extracted.confidence * 100) : null;

  return (
    <>
      <tr className="border-b border-charcoal/10 align-top transition-colors hover:bg-ivory/50">
        <td className="whitespace-nowrap px-4 py-3.5 pl-5">
          <span className="font-mono text-[12px] tabular-nums text-charcoal">
            {String(row.rowNumber).padStart(3, "0")}
          </span>
          <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
            Spreadsheet row
          </p>
        </td>
        <td className="min-w-[14rem] px-4 py-3.5">
          <p className="text-[12px] leading-relaxed text-charcoal/75">
            {row.rawText || "No text in this row."}
          </p>
          {rawCols.length > 0 ? (
            <details className="mt-2">
              <summary className="cursor-pointer font-mono text-[8px] uppercase tracking-label text-charcoal/45 hover:text-charcoal">
                Raw cells ({rawCols.length})
              </summary>
              <dl className="mt-1.5 space-y-1 border-l-2 border-charcoal/15 pl-2.5">
                {rawCols.map((entry) => (
                  <div key={entry.key} className="font-mono text-[9px] leading-snug">
                    <dt className="inline text-charcoal/40">{entry.key}: </dt>
                    <dd className="inline text-charcoal/70">{entry.value || "—"}</dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : null}
        </td>
        <td className="min-w-[15rem] px-4 py-3.5">
          {extracted ? (
            <div className="space-y-1 text-[12px] text-charcoal/75">
              <p className="font-mono text-[12px] uppercase tracking-wide text-charcoal">
                {valueOrDash(extracted.designation)}
              </p>
              <p>
                {valueOrDash(extracted.manufacturer)} · {extracted.condition ?? "Condition unknown"}
              </p>
              <p className="font-mono text-[10px] text-charcoal/55">
                Qty {valueOrDash(extracted.quantity)} {extracted.unit ?? ""} · Bore{" "}
                {valueOrDash(extracted.boreMm)} · OD {valueOrDash(extracted.outerDiameterMm)} · W{" "}
                {valueOrDash(extracted.widthMm)}
              </p>
              {extracted.binLocation ? (
                <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                  Bin {extracted.binLocation}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
              {batchStatus === "PROCESSING" || batchStatus === "UPLOADED"
                ? "Waiting for AI extraction…"
                : "No extracted data."}
            </p>
          )}
        </td>
        <td className="min-w-[12rem] px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill
              tone={
                row.reviewStatus === "APPROVED"
                  ? "positive"
                  : row.reviewStatus === "REJECTED"
                    ? "negative"
                    : "pending"
              }
            >
              {row.reviewStatus === "PENDING"
                ? "Pending review"
                : row.reviewStatus === "APPROVED"
                  ? "Approved"
                  : "Rejected"}
            </StatusPill>
            {confidencePct !== null ? (
              <StatusPill tone={confidencePct >= 70 ? "neutral" : "solid"}>
                Confidence {confidencePct}%
              </StatusPill>
            ) : null}
            {row.validationStatus === "INVALID" ? (
              <StatusPill tone="negative">Validation errors</StatusPill>
            ) : row.validationStatus === "WARNINGS" ? (
              <StatusPill tone="solid">Warnings</StatusPill>
            ) : row.validationStatus === "VALID" ? (
              <StatusPill tone="positive">Checks passed</StatusPill>
            ) : (
              <StatusPill tone="muted">Checks pending</StatusPill>
            )}
          </div>

          {row.validationErrors.length > 0 ? (
            <ul className="mt-2 space-y-1 border border-charcoal bg-charcoal/[0.03] px-2 py-1.5">
              {row.validationErrors.map((item) => (
                <li key={item} className="text-[11px] leading-snug text-charcoal">
                  <TriangleAlert aria-hidden="true" className="mr-1 inline h-3 w-3 text-safety-ink" />
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
          {row.validationWarnings.length > 0 ? (
            <ul className="mt-2 space-y-1 border border-safety-ink/35 bg-safety/[0.05] px-2 py-1.5">
              {row.validationWarnings.map((item) => (
                <li key={item} className="text-[11px] leading-snug text-charcoal/70">
                  {item}
                </li>
              ))}
            </ul>
          ) : null}

          {row.reviewStatus !== "PENDING" ? (
            <div className="mt-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
              <p>
                {row.reviewStatus === "APPROVED" ? "Approved" : "Rejected"}
                {row.reviewer ? ` by ${row.reviewer.name}` : ""}
                {row.reviewedAt ? ` · ${formatDate(row.reviewedAt)}` : ""}
              </p>
              {row.rejectionReason ? <p className="mt-1 normal-case tracking-normal">Reason: {row.rejectionReason}</p> : null}
              {row.inventoryItemId ? (
                <p className="mt-1 text-charcoal/60">Inventory record created · {row.inventoryItemId}</p>
              ) : null}
            </div>
          ) : null}
        </td>
        <td className="whitespace-nowrap px-4 py-3.5 pr-5 text-right">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className={`${btn.outline} px-2.5 py-1.5 text-[9px]`}
          >
            {expanded ? "Close" : canReview ? "Review / edit" : "Inspect"}
            {expanded ? (
              <ChevronUp aria-hidden="true" className="h-3 w-3" />
            ) : (
              <ChevronDown aria-hidden="true" className="h-3 w-3" />
            )}
          </button>
        </td>
      </tr>

      {expanded ? (
        <tr className="border-b border-charcoal/15 bg-ivory/35">
          <td colSpan={5} className="px-4 py-4 sm:px-5">
            {error ? (
              <p role="alert" className="mb-3 border border-safety-ink/50 bg-safety/[0.08] px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/75">
                {error}
              </p>
            ) : null}
            {note ? (
              <p role="status" className="mb-3 border border-charcoal/20 bg-white px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/65">
                {note}
              </p>
            ) : null}

            {!extracted ? (
              <div className="border border-dashed border-charcoal/25 bg-white px-4 py-5">
                <p className="font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/55">
                  No extracted fields exist for this row. Raw cells stay available above. If extraction failed for this row, reject it and upload a corrected file.
                </p>
                {row.reviewStatus === "PENDING" && batchStatus !== "PROCESSING" && batchStatus !== "UPLOADED" ? (
                  <div className="mt-3">
                    <label htmlFor={`reject-${row.id}`} className={labelClass}>
                      Rejection reason (optional)
                    </label>
                    <input
                      id={`reject-${row.id}`}
                      value={rejectReason}
                      onChange={(event) => setRejectReason(event.target.value)}
                      maxLength={500}
                      placeholder="For example: extraction failed, not a spare part"
                      className={`${inputClass} mt-1`}
                    />
                    <button
                      type="button"
                      onClick={() => void handleReject()}
                      disabled={busy !== null}
                      className={`${btn.dark} mt-2 px-3 py-2 text-[9px]`}
                    >
                      <X aria-hidden="true" className="h-3 w-3" />
                      {busy === "reject" ? "Rejecting" : "Reject row"}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                      Extracted fields · row {row.rowNumber}
                    </h3>
                    <p className="mt-1 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
                      Original description is preserved above and in the part description field. Edit any field, save, then approve or reject.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <StatusPill tone="muted">AI confidence {confidencePct}%</StatusPill>
                    <StatusPill tone="neutral">Model {extracted.groqModel ?? "—"}</StatusPill>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="sm:col-span-2 lg:col-span-3">
                    <FieldLabel field="partDescription" extracted={extracted} htmlFor={`${row.id}-partDescription`} />
                    <textarea
                      id={`${row.id}-partDescription`}
                      rows={2}
                      value={draft.partDescription}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, partDescription: event.target.value }))}
                      placeholder="Original description"
                      className={`${inputClass} mt-1`}
                    />
                  </div>

                  <div>
                    <FieldLabel field="designation" extracted={extracted} htmlFor={`${row.id}-designation`} />
                    <input
                      id={`${row.id}-designation`}
                      value={draft.designation}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, designation: event.target.value }))}
                      placeholder="6205-2RS"
                      className={`${inputClass} mt-1 uppercase`}
                    />
                  </div>
                  <div>
                    <FieldLabel field="manufacturer" extracted={extracted} htmlFor={`${row.id}-manufacturer`} />
                    <input
                      id={`${row.id}-manufacturer`}
                      value={draft.manufacturer}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, manufacturer: event.target.value }))}
                      placeholder="SKF"
                      className={`${inputClass} mt-1`}
                    />
                  </div>
                  <div>
                    <FieldLabel field="manufacturerPartNumber" extracted={extracted} htmlFor={`${row.id}-mpn`} />
                    <input
                      id={`${row.id}-mpn`}
                      value={draft.manufacturerPartNumber}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, manufacturerPartNumber: event.target.value }))}
                      placeholder="Optional"
                      className={`${inputClass} mt-1`}
                    />
                  </div>

                  <div>
                    <FieldLabel field="quantity" extracted={extracted} htmlFor={`${row.id}-quantity`} />
                    <input
                      id={`${row.id}-quantity`}
                      inputMode="numeric"
                      value={draft.quantity}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, quantity: event.target.value }))}
                      placeholder="0"
                      className={`${inputClass} mt-1 tabular-nums`}
                    />
                  </div>
                  <div>
                    <FieldLabel field="unit" extracted={extracted} htmlFor={`${row.id}-unit`} />
                    <input
                      id={`${row.id}-unit`}
                      value={draft.unit}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, unit: event.target.value }))}
                      placeholder="pcs"
                      className={`${inputClass} mt-1`}
                    />
                  </div>
                  <div>
                    <FieldLabel field="condition" extracted={extracted} htmlFor={`${row.id}-condition`} />
                    <select
                      id={`${row.id}-condition`}
                      value={draft.condition}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, condition: event.target.value }))}
                      className={`${inputClass} mt-1`}
                    >
                      <option value="">Unknown / not stated</option>
                      {(Object.keys(conditionLabel) as PartCondition[]).map((condition) => (
                        <option key={condition} value={condition}>
                          {conditionLabel[condition]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <FieldLabel field="boreMm" extracted={extracted} htmlFor={`${row.id}-bore`} />
                    <input
                      id={`${row.id}-bore`}
                      inputMode="numeric"
                      value={draft.boreMm}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, boreMm: event.target.value }))}
                      placeholder="Not stated"
                      className={`${inputClass} mt-1 tabular-nums`}
                    />
                  </div>
                  <div>
                    <FieldLabel field="outerDiameterMm" extracted={extracted} htmlFor={`${row.id}-od`} />
                    <input
                      id={`${row.id}-od`}
                      inputMode="numeric"
                      value={draft.outerDiameterMm}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, outerDiameterMm: event.target.value }))}
                      placeholder="Not stated"
                      className={`${inputClass} mt-1 tabular-nums`}
                    />
                  </div>
                  <div>
                    <FieldLabel field="widthMm" extracted={extracted} htmlFor={`${row.id}-width`} />
                    <input
                      id={`${row.id}-width`}
                      inputMode="numeric"
                      value={draft.widthMm}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, widthMm: event.target.value }))}
                      placeholder="Not stated"
                      className={`${inputClass} mt-1 tabular-nums`}
                    />
                  </div>

                  <div>
                    <FieldLabel field="category" extracted={extracted} htmlFor={`${row.id}-category`} />
                    <input
                      id={`${row.id}-category`}
                      value={draft.category}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, category: event.target.value }))}
                      placeholder="Not stated"
                      className={`${inputClass} mt-1`}
                    />
                  </div>
                  <div>
                    <FieldLabel field="binLocation" extracted={extracted} htmlFor={`${row.id}-bin`} />
                    <input
                      id={`${row.id}-bin`}
                      value={draft.binLocation}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, binLocation: event.target.value }))}
                      placeholder="Not stated"
                      className={`${inputClass} mt-1`}
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <FieldLabel field="additionalSpecifications" extracted={extracted} htmlFor={`${row.id}-specs`} />
                    <textarea
                      id={`${row.id}-specs`}
                      rows={2}
                      value={draft.additionalSpecifications}
                      disabled={!canEdit}
                      onChange={(event) => setDraft((d) => ({ ...d, additionalSpecifications: event.target.value }))}
                      placeholder="Not stated"
                      className={`${inputClass} mt-1`}
                    />
                  </div>
                </div>

                {inferredFields.length > 0 && row.reviewStatus === "PENDING" ? (
                  <label className="mt-3 flex cursor-pointer items-start gap-2.5 border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={confirmInferred}
                      disabled={!canEdit}
                      onChange={(event) => setConfirmInferred(event.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-charcoal"
                    />
                    <span className="text-[11px] leading-relaxed text-charcoal/75">
                      I checked the AI-inferred values ({inferredFields.map((field) => extractionFieldLabels[field]).join(", ")}) and confirm them. They were not explicitly stated in the spreadsheet row.
                    </span>
                  </label>
                ) : null}

                {canReview ? (
                  <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-charcoal/15 pt-3">
                    <div className="min-w-[14rem] flex-1">
                      <label htmlFor={`reason-${row.id}`} className={labelClass}>
                        Rejection reason (optional)
                      </label>
                      <input
                        id={`reason-${row.id}`}
                        value={rejectReason}
                        disabled={busy !== null}
                        onChange={(event) => setRejectReason(event.target.value)}
                        maxLength={500}
                        placeholder="For example: duplicate stock or wrong part"
                        className={`${inputClass} mt-1`}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void saveRow()}
                        disabled={busy !== null || !dirty}
                        className={`${btn.outline} px-3 py-2 text-[9px]`}
                      >
                        <Save aria-hidden="true" className="h-3 w-3" />
                        {busy === "save" ? "Saving" : dirty ? "Save changes" : "Saved"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleApprove()}
                        disabled={busy !== null || !canApprove}
                        title={
                          !canApprove && row.validationErrors.length > 0
                            ? "Fix validation errors before approval."
                            : undefined
                        }
                        className={`${btn.solid} px-3 py-2 text-[9px]`}
                      >
                        <Check aria-hidden="true" className="h-3 w-3" />
                        {busy === "approve" ? "Approving" : "Approve and save to inventory"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReject()}
                        disabled={busy !== null}
                        className={`${btn.dark} px-3 py-2 text-[9px]`}
                      >
                        <X aria-hidden="true" className="h-3 w-3" />
                        {busy === "reject" ? "Rejecting" : "Reject"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 border-t border-charcoal/15 pt-3 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
                    {row.reviewStatus === "APPROVED"
                      ? "This row is approved and locked. Edit the inventory record from the inventory screen if stock changes."
                      : row.reviewStatus === "REJECTED"
                        ? "This row is rejected and kept for inspection."
                        : "Wait for extraction to finish before reviewing this row."}
                  </p>
                )}
              </>
            )}
          </td>
        </tr>
      ) : null}
    </>
  );
}
