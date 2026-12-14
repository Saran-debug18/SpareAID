"use client";

import { useState } from "react";
import { ArrowRight, Info, X } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { sendJson } from "~/lib/client-api";
import {
  conditionLabel,
  type HolderSummary,
  type InventoryRecord,
  type PartCondition,
} from "@/components/inventory/types";

const inputBase =
  "w-full border bg-white px-3 py-2.5 text-[13px] text-charcoal placeholder:text-charcoal/30 focus:outline-none";

type Values = {
  holderId: string;
  designation: string;
  manufacturer: string;
  condition: PartCondition;
  boreMm: string;
  outerDiameterMm: string;
  widthMm: string;
  manufacturerPartNumber: string;
  binLocation: string;
  recordedQuantity: string;
  confirmedQuantity: string;
  reservedQuantity: string;
  checkedNow: boolean;
};

function initialValues(holders: HolderSummary[], record?: InventoryRecord): Values {
  return {
    holderId: record?.holderId ?? holders.find((holder) => holder.active)?.id ?? "",
    designation: record?.designation ?? "",
    manufacturer: record?.manufacturer ?? "",
    condition: record?.condition ?? "NEW",
    boreMm: record?.boreMm != null ? String(record.boreMm) : "",
    outerDiameterMm:
      record?.outerDiameterMm != null ? String(record.outerDiameterMm) : "",
    widthMm: record?.widthMm != null ? String(record.widthMm) : "",
    manufacturerPartNumber: record?.manufacturerPartNumber ?? "",
    binLocation: record?.binLocation ?? "",
    recordedQuantity: record ? String(record.recordedQuantity) : "0",
    confirmedQuantity: record ? String(record.confirmedQuantity) : "0",
    reservedQuantity: record ? String(record.reservedQuantity) : "0",
    checkedNow: false,
  };
}

type Errors = Partial<Record<keyof Values | "form", string>>;

function parseDimension(value: string, label: string, errors: Errors, field: keyof Values) {
  const text = value.trim();
  if (!text) return undefined;
  const number = Number(text);
  if (!Number.isInteger(number) || number < 1 || number > 5000) {
    errors[field] = `${label} must be a whole number from 1 to 5000 mm. Leave it empty if it is not stated.`;
    return undefined;
  }
  return number;
}

function parseQuantity(value: string, label: string, errors: Errors, field: keyof Values) {
  const text = value.trim();
  if (!text) {
    errors[field] = `Enter ${label.toLowerCase()}.`;
    return null;
  }
  const number = Number(text);
  if (!Number.isInteger(number) || number < 0) {
    errors[field] = `${label} must be a whole number, zero or more.`;
    return null;
  }
  if (number > 1_000_000) {
    errors[field] = `${label} is too large.`;
    return null;
  }
  return number;
}

function validate(values: Values, editing: boolean): Errors {
  const errors: Errors = {};
  const designation = values.designation.trim().toUpperCase().replace(/\s+/g, " ");

  if (!editing && !values.holderId) {
    errors.holderId = "Choose the holder that stores this stock.";
  }

  if (!designation) {
    errors.designation = "Enter a part designation. Example: 6205-2RS.";
  } else if (designation.length < 3) {
    errors.designation = "A designation needs at least 3 characters.";
  } else if (!/^[A-Z0-9][A-Z0-9 ./-]*$/.test(designation)) {
    errors.designation = "Use letters, numbers, spaces, dots, slashes or dashes only.";
  } else if (designation.length > 120) {
    errors.designation = "A designation can have at most 120 characters.";
  }

  if (!values.manufacturer.trim()) {
    errors.manufacturer = "Enter the manufacturer.";
  } else if (values.manufacturer.trim().length > 160) {
    errors.manufacturer = "Keep the manufacturer name under 160 characters.";
  }

  const boreMm = parseDimension(values.boreMm, "Bore", errors, "boreMm");
  const outerDiameterMm = parseDimension(
    values.outerDiameterMm,
    "Outer diameter",
    errors,
    "outerDiameterMm",
  );
  const widthMm = parseDimension(values.widthMm, "Width", errors, "widthMm");
  void boreMm;
  void outerDiameterMm;
  void widthMm;

  const recordedQuantity = parseQuantity(
    values.recordedQuantity,
    "Recorded quantity",
    errors,
    "recordedQuantity",
  );
  const confirmedQuantity = parseQuantity(
    values.confirmedQuantity,
    "Confirmed quantity",
    errors,
    "confirmedQuantity",
  );
  const reservedQuantity = parseQuantity(
    values.reservedQuantity,
    "Reserved quantity",
    errors,
    "reservedQuantity",
  );

  if (
    confirmedQuantity !== null &&
    reservedQuantity !== null &&
    reservedQuantity > confirmedQuantity
  ) {
    errors.reservedQuantity =
      "Reserved quantity cannot be more than confirmed quantity.";
  }

  return errors;
}

/** A payload with only the fields an edit actually changes. */
function changePayload(values: Values, record: InventoryRecord) {
  const payload: Record<string, unknown> = {};
  const designation = values.designation.trim().toUpperCase().replace(/\s+/g, " ");
  const manufacturer = values.manufacturer.trim();

  if (designation !== record.designation) payload.designation = designation;
  if (manufacturer !== record.manufacturer) payload.manufacturer = manufacturer;
  if (values.condition !== record.condition) payload.condition = values.condition;

  const dims: [keyof Values, keyof InventoryRecord][] = [
    ["boreMm", "boreMm"],
    ["outerDiameterMm", "outerDiameterMm"],
    ["widthMm", "widthMm"],
  ];
  for (const [field, recordField] of dims) {
    const raw = String(values[field] ?? "").trim();
    const next = raw ? Number(raw) : null;
    if (next !== record[recordField]) payload[field] = next ?? undefined;
  }

  const optionalText: [keyof Values, keyof InventoryRecord][] = [
    ["manufacturerPartNumber", "manufacturerPartNumber"],
    ["binLocation", "binLocation"],
  ];
  for (const [field, recordField] of optionalText) {
    const raw = String(values[field] ?? "").trim();
    const next = raw ? raw : null;
    if (next !== record[recordField]) payload[field] = raw;
  }

  const numbers: [keyof Values, keyof InventoryRecord][] = [
    ["recordedQuantity", "recordedQuantity"],
    ["confirmedQuantity", "confirmedQuantity"],
    ["reservedQuantity", "reservedQuantity"],
  ];
  for (const [field, recordField] of numbers) {
    const next = Number(values[field]);
    if (next !== record[recordField]) payload[field] = next;
  }

  if (values.checkedNow) payload.lastVerifiedAt = new Date().toISOString();

  return payload;
}

export function InventoryRecordForm({
  holders,
  record,
  onSaved,
  onCancel,
}: {
  holders: HolderSummary[];
  record?: InventoryRecord;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const editing = Boolean(record);
  const [values, setValues] = useState<Values>(() => initialValues(holders, record));
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeHolders = holders.filter((holder) => holder.active);
  const shownErrors: Errors = submitted ? errors : {};

  function setField<K extends keyof Values>(field: K, value: Values[K]) {
    setValues((current) => {
      const next = { ...current, [field]: value };
      if (submitted) setErrors(validate(next, editing));
      return next;
    });
    setNotice(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validate(values, editing);
    setErrors(nextErrors);
    setSubmitted(true);
    setApiError(null);

    if (Object.keys(nextErrors).length > 0) return;

    const designation = values.designation.trim().toUpperCase().replace(/\s+/g, " ");
    const manufacturer = values.manufacturer.trim();

    let body: Record<string, unknown>;

    if (record) {
      body = changePayload(values, record);
      if (Object.keys(body).length === 0) {
        setNotice("Nothing changed, so nothing was saved.");
        return;
      }
    } else {
      body = {
        holderId: values.holderId,
        designation,
        manufacturer,
        condition: values.condition,
        recordedQuantity: Number(values.recordedQuantity),
        confirmedQuantity: Number(values.confirmedQuantity),
        reservedQuantity: Number(values.reservedQuantity),
        ...(values.boreMm.trim() ? { boreMm: Number(values.boreMm) } : {}),
        ...(values.outerDiameterMm.trim()
          ? { outerDiameterMm: Number(values.outerDiameterMm) }
          : {}),
        ...(values.widthMm.trim() ? { widthMm: Number(values.widthMm) } : {}),
        ...(values.manufacturerPartNumber.trim()
          ? { manufacturerPartNumber: values.manufacturerPartNumber.trim() }
          : {}),
        ...(values.binLocation.trim() ? { binLocation: values.binLocation.trim() } : {}),
        ...(values.checkedNow ? { lastVerifiedAt: new Date().toISOString() } : {}),
      };
    }

    setPending(true);
    const result = await sendJson<InventoryRecord>(
      record ? `/api/inventory/${encodeURIComponent(record.id)}` : "/api/inventory",
      record ? "PATCH" : "POST",
      body,
    );
    setPending(false);

    if (!result.ok) {
      setApiError(result.message);
      setErrors((current) => ({ ...current, ...result.fields, form: result.message }));
      return;
    }

    onSaved();
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/15 px-4 py-3 sm:px-5">
        <div>
          <h2 className="font-mono text-[10px] uppercase tracking-label text-charcoal">
            {editing ? `Edit ${record?.designation}` : "Add a stock record"}
          </h2>
          <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/45">
            {editing
              ? `Holder ${record?.holder.code} is fixed. Only changed fields are sent.`
              : "The record is written to PostgreSQL and audited in the same transaction."}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close form"
          className="flex h-7 w-7 items-center justify-center border border-charcoal/20 text-charcoal/60 hover:text-charcoal"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-4 px-4 py-4 sm:px-5">
        {apiError ? (
          <p
            role="alert"
            className="border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/70"
          >
            {apiError}
          </p>
        ) : null}
        {notice ? (
          <p
            role="status"
            className="border border-charcoal/15 bg-ivory/60 px-3 py-2.5 font-mono text-[9px] uppercase tracking-label text-charcoal/55"
          >
            {notice}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="holderId"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Holder <span className="text-safety-ink">*</span>
            </label>
            <select
              id="holderId"
              value={values.holderId}
              disabled={editing}
              onChange={(event) => setField("holderId", event.target.value)}
              aria-invalid={Boolean(shownErrors.holderId)}
              className={`${inputBase} mt-2 appearance-none ${
                shownErrors.holderId ? "border-safety-ink" : "border-charcoal/25"
              } disabled:bg-charcoal/[0.04] disabled:text-charcoal/50`}
            >
              <option value="">Choose a holder</option>
              {activeHolders.map((holder) => (
                <option key={holder.id} value={holder.id}>
                  {holder.code} · {holder.name}
                </option>
              ))}
            </select>
            {shownErrors.holderId ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                {shownErrors.holderId}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="condition"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Condition
            </label>
            <select
              id="condition"
              value={values.condition}
              onChange={(event) =>
                setField("condition", event.target.value as PartCondition)
              }
              className={`${inputBase} mt-2 appearance-none border-charcoal/25`}
            >
              {(Object.keys(conditionLabel) as PartCondition[]).map((value) => (
                <option key={value} value={value}>
                  {conditionLabel[value]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="designation"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Part designation <span className="text-safety-ink">*</span>
            </label>
            <input
              id="designation"
              value={values.designation}
              onChange={(event) => setField("designation", event.target.value)}
              placeholder="6205-2RS"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(shownErrors.designation)}
              className={`${inputBase} mt-2 font-mono uppercase tracking-wide ${
                shownErrors.designation ? "border-safety-ink" : "border-charcoal/25"
              }`}
            />
            {shownErrors.designation ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                {shownErrors.designation}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="manufacturer"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Manufacturer <span className="text-safety-ink">*</span>
            </label>
            <input
              id="manufacturer"
              value={values.manufacturer}
              onChange={(event) => setField("manufacturer", event.target.value)}
              placeholder="SKF"
              autoComplete="off"
              aria-invalid={Boolean(shownErrors.manufacturer)}
              className={`${inputBase} mt-2 ${
                shownErrors.manufacturer ? "border-safety-ink" : "border-charcoal/25"
              }`}
            />
            {shownErrors.manufacturer ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                {shownErrors.manufacturer}
              </p>
            ) : null}
          </div>
        </div>

        <fieldset className="border border-charcoal/15 p-3">
          <legend className="px-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/55">
            Boundary dimensions (mm) · optional
          </legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { id: "boreMm", label: "Bore", placeholder: "25" },
              { id: "outerDiameterMm", label: "Outer diameter", placeholder: "52" },
              { id: "widthMm", label: "Width", placeholder: "15" },
            ].map((field) => (
              <div key={field.id}>
                <label
                  htmlFor={field.id}
                  className="font-mono text-[8px] uppercase tracking-label text-charcoal/45"
                >
                  {field.label}
                </label>
                <input
                  id={field.id}
                  inputMode="numeric"
                  value={String(values[field.id as keyof Values] ?? "")}
                  onChange={(event) =>
                    setField(field.id as keyof Values, event.target.value as never)
                  }
                  placeholder={field.placeholder}
                  aria-invalid={Boolean(shownErrors[field.id as keyof Values])}
                  className={`${inputBase} mt-1 tabular-nums ${
                    shownErrors[field.id as keyof Values]
                      ? "border-safety-ink"
                      : "border-charcoal/25"
                  }`}
                />
              </div>
            ))}
          </div>
          {(["boreMm", "outerDiameterMm", "widthMm"] as const).map((field) =>
            shownErrors[field] ? (
              <p
                key={field}
                className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink"
              >
                {shownErrors[field]}
              </p>
            ) : null,
          )}
          <p className="mt-2 flex items-start gap-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
            <Info aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
            Leave a value empty when the holder did not record it. The matching
            engine never guesses a dimension, and a missing value can put a
            candidate in T4.
          </p>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="recordedQuantity"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Recorded quantity <span className="text-safety-ink">*</span>
            </label>
            <input
              id="recordedQuantity"
              inputMode="numeric"
              value={values.recordedQuantity}
              onChange={(event) => setField("recordedQuantity", event.target.value)}
              aria-invalid={Boolean(shownErrors.recordedQuantity)}
              className={`${inputBase} mt-2 tabular-nums ${
                shownErrors.recordedQuantity ? "border-safety-ink" : "border-charcoal/25"
              }`}
            />
            {shownErrors.recordedQuantity ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                {shownErrors.recordedQuantity}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="confirmedQuantity"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Confirmed quantity <span className="text-safety-ink">*</span>
            </label>
            <input
              id="confirmedQuantity"
              inputMode="numeric"
              value={values.confirmedQuantity}
              onChange={(event) => setField("confirmedQuantity", event.target.value)}
              aria-invalid={Boolean(shownErrors.confirmedQuantity)}
              className={`${inputBase} mt-2 tabular-nums ${
                shownErrors.confirmedQuantity ? "border-safety-ink" : "border-charcoal/25"
              }`}
            />
            {shownErrors.confirmedQuantity ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                {shownErrors.confirmedQuantity}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="reservedQuantity"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Reserved quantity <span className="text-safety-ink">*</span>
            </label>
            <input
              id="reservedQuantity"
              inputMode="numeric"
              value={values.reservedQuantity}
              onChange={(event) => setField("reservedQuantity", event.target.value)}
              aria-invalid={Boolean(shownErrors.reservedQuantity)}
              className={`${inputBase} mt-2 tabular-nums ${
                shownErrors.reservedQuantity ? "border-safety-ink" : "border-charcoal/25"
              }`}
            />
            {shownErrors.reservedQuantity ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">
                {shownErrors.reservedQuantity}
              </p>
            ) : null}
          </div>
        </div>

        <p className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
          Recorded quantity is what the holder wrote. Confirmed quantity is what
          a person counted on the shelf. Reserved stock is not available stock.
        </p>

        <label className="flex cursor-pointer items-start gap-2.5 border border-charcoal/15 bg-ivory/50 px-3 py-2.5">
          <input
            type="checkbox"
            checked={values.checkedNow}
            onChange={(event) => setField("checkedNow", event.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-charcoal"
          />
          <span className="text-[11px] leading-relaxed text-charcoal/65">
            A person counted this stock on the shelf just now. This records a
            physical check and clears the stale mark. Leave it off for a
            holder-reported figure.
          </span>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="manufacturerPartNumber"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Manufacturer part number
            </label>
            <input
              id="manufacturerPartNumber"
              value={values.manufacturerPartNumber}
              onChange={(event) =>
                setField("manufacturerPartNumber", event.target.value)
              }
              placeholder="Optional"
              autoComplete="off"
              className={`${inputBase} mt-2 border-charcoal/25`}
            />
          </div>
          <div>
            <label
              htmlFor="binLocation"
              className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
            >
              Bin location
            </label>
            <input
              id="binLocation"
              value={values.binLocation}
              onChange={(event) => setField("binLocation", event.target.value)}
              placeholder="Optional, for example A-03-02"
              autoComplete="off"
              className={`${inputBase} mt-2 border-charcoal/25`}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-charcoal/15 bg-ivory/40 px-4 py-3 sm:px-5">
        <button type="button" onClick={onCancel} className={btn.outline}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={btn.solid}>
          {pending ? "Saving" : editing ? "Save changes" : "Create record"}
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>
    </form>
  );
}
