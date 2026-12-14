"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Info } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { Panel } from "@/components/app/panel";
import { DemoNote } from "@/components/app/empty-state";
import { sendJson } from "~/lib/client-api";

type Values = {
  designation: string;
  manufacturer: string;
  quantity: string;
  urgency: string;
  boreMm: string;
  outerDiameterMm: string;
  widthMm: string;
  machineLine: string;
  notes: string;
  requesterEmail: string;
  requesterName: string;
};

const emptyValues: Values = {
  designation: "",
  manufacturer: "",
  quantity: "4",
  urgency: "PLANNED_MAINTENANCE",
  boreMm: "",
  outerDiameterMm: "",
  widthMm: "",
  machineLine: "",
  notes: "",
  requesterEmail: "",
  requesterName: "",
};

const inputBase =
  "w-full border bg-white px-3 py-2.5 text-[13px] text-charcoal placeholder:text-charcoal/30 focus:outline-none focus:ring-0";

function normalizeDesignation(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

function dimensionError(value: string, label: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const n = Number(text);
  if (!Number.isInteger(n) || n < 1 || n > 5000) {
    return `${label} must be a whole number from 1 to 5000 mm, or empty if not stated.`;
  }
  return null;
}

function validate(values: Values) {
  const errors: Partial<Record<keyof Values, string>> = {};
  const designation = normalizeDesignation(values.designation);

  if (!designation) {
    errors.designation = "Enter a part designation. Example: 6205-2RS.";
  } else if (designation.length < 3) {
    errors.designation = "A designation needs at least 3 characters.";
  } else if (!/^[A-Z0-9][A-Z0-9 ./-]*$/.test(designation)) {
    errors.designation = "Use letters, numbers, spaces, dots, slashes or dashes only.";
  } else if (designation.length > 120) {
    errors.designation = "A designation can have at most 120 characters.";
  }

  const quantity = Number(values.quantity);
  if (!values.quantity.trim()) {
    errors.quantity = "Enter the required quantity.";
  } else if (!Number.isInteger(quantity) || quantity < 1) {
    errors.quantity = "Enter a whole number, 1 or more.";
  } else if (quantity > 100000) {
    errors.quantity = "Quantity is too large.";
  }

  const boreErr = dimensionError(values.boreMm, "Bore");
  if (boreErr) errors.boreMm = boreErr;
  const odErr = dimensionError(values.outerDiameterMm, "Outer diameter");
  if (odErr) errors.outerDiameterMm = odErr;
  const wErr = dimensionError(values.widthMm, "Width");
  if (wErr) errors.widthMm = wErr;

  if (values.manufacturer.length > 160) {
    errors.manufacturer = "Keep the manufacturer name under 160 characters.";
  }
  if (values.machineLine.length > 160) {
    errors.machineLine = "Keep the machine line under 160 characters.";
  }
  if (values.notes.length > 2000) {
    errors.notes = "Keep notes under 2000 characters.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.requesterEmail.trim())) {
    errors.requesterEmail = "Enter a valid email address. It identifies the requester until sign-in exists.";
  }
  if (values.requesterName.trim().length > 160) {
    errors.requesterName = "Keep the name under 160 characters.";
  }
  return errors;
}

export function RequestForm() {
  const router = useRouter();
  const [values, setValues] = useState(emptyValues);
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [pending, setPending] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  const normalized = normalizeDesignation(values.designation);
  const errorCount = Object.keys(errors).length;
  const liveErrors = useMemo(() => (submitAttempted ? errors : {}), [errors, submitAttempted]);

  function setField(field: keyof Values, value: string) {
    setValues((current) => {
      const next = { ...current, [field]: value };
      if (submitAttempted) setErrors(validate(next));
      return next;
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validate(values);
    setErrors(nextErrors);
    setSubmitAttempted(true);
    setApiError(null);
    if (Object.keys(nextErrors).length > 0) {
      window.requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }

    const body: Record<string, unknown> = {
      designation: normalized,
      quantity: Number(values.quantity),
      urgency: values.urgency,
      requesterEmail: values.requesterEmail.trim().toLowerCase(),
      ...(values.manufacturer.trim() ? { manufacturer: values.manufacturer.trim() } : {}),
      ...(values.boreMm.trim() ? { boreMm: Number(values.boreMm) } : {}),
      ...(values.outerDiameterMm.trim() ? { outerDiameterMm: Number(values.outerDiameterMm) } : {}),
      ...(values.widthMm.trim() ? { widthMm: Number(values.widthMm) } : {}),
      ...(values.machineLine.trim() ? { machineLine: values.machineLine.trim() } : {}),
      ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
      ...(values.requesterName.trim() ? { requesterName: values.requesterName.trim() } : {}),
    };

    setPending(true);
    const result = await sendJson<{ id: string }>("/api/requests", "POST", body);
    setPending(false);

    if (!result.ok) {
      setApiError(result.message);
      const mapped: Partial<Record<keyof Values, string>> = {};
      for (const [path, message] of Object.entries(result.fields)) {
        if (path in emptyValues && typeof message === "string") mapped[path as keyof Values] = message;
      }
      setErrors((c) => ({ ...c, ...mapped }));
      return;
    }
    router.push(`/requests/${encodeURIComponent(result.data.id)}/matches`);
  }

  function clearForm() {
    setValues(emptyValues);
    setErrors({});
    setSubmitAttempted(false);
    setApiError(null);
  }

  function loadExample() {
    setValues({
      ...emptyValues,
      designation: "6205-2RS",
      quantity: "4",
      urgency: "LINE_STOPPED",
      boreMm: "25",
      outerDiameterMm: "52",
      widthMm: "15",
      notes: "Production line stopped. Need 4 pieces as soon as possible.",
    });
    setErrors({});
  }

  const fieldError = (id: keyof Values) => liveErrors[id];

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="lg:col-span-7 xl:col-span-8">
        <form onSubmit={handleSubmit} noValidate className="border border-charcoal/15 bg-white">
          <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5">
            <p className="font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
              The request is stored in PostgreSQL, then the real matching API runs. No demo fallback.
            </p>
          </div>

          <div className="space-y-4 px-4 py-5 sm:px-5">
            {submitAttempted && errorCount > 0 ? (
              <div ref={summaryRef} tabIndex={-1} role="alert" className="border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5">
                <p className="font-mono text-[9px] uppercase tracking-label text-safety-ink">
                  {errorCount} field{errorCount === 1 ? " needs" : "s need"} attention
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-charcoal/70">Correct the marked fields, then select FIND MATCHES again.</p>
              </div>
            ) : null}
            {apiError ? (
              <p role="alert" className="border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/70">{apiError}</p>
            ) : null}

            <div>
              <label htmlFor="designation" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                Part designation <span className="text-safety-ink">*</span>
              </label>
              <input
                id="designation" name="designation" value={values.designation}
                onChange={(e) => setField("designation", e.target.value)}
                onBlur={() => { if (submitAttempted) setErrors(validate(values)); }}
                placeholder="6205-2RS" autoComplete="off" spellCheck={false}
                aria-invalid={Boolean(fieldError("designation"))}
                aria-describedby={fieldError("designation") ? "designation-error" : "designation-help"}
                className={`${inputBase} mt-2 font-mono uppercase tracking-wide ${fieldError("designation") ? "border-safety-ink" : "border-charcoal/25"}`}
              />
              {fieldError("designation") ? (
                <p id="designation-error" className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError("designation")}</p>
              ) : (
                <p id="designation-help" className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/35">The marking on the old part is the best input.</p>
              )}
              {normalized.length >= 3 ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border border-charcoal/15 bg-ivory/70 px-2.5 py-2">
                  <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">Normalized value</span>
                  <span className="font-mono text-[10px] uppercase tracking-label text-charcoal">{normalized}</span>
                </div>
              ) : null}
            </div>

            <fieldset className="border border-charcoal/15 p-3">
              <legend className="px-1.5 font-mono text-[9px] uppercase tracking-label text-charcoal/55">
                Boundary dimensions (mm) · optional
              </legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { id: "boreMm" as const, label: "Bore", placeholder: "25" },
                  { id: "outerDiameterMm" as const, label: "Outer diameter", placeholder: "52" },
                  { id: "widthMm" as const, label: "Width", placeholder: "15" },
                ].map((field) => (
                  <div key={field.id}>
                    <label htmlFor={field.id} className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">{field.label}</label>
                    <input
                      id={field.id} inputMode="numeric" value={values[field.id]}
                      onChange={(e) => setField(field.id, e.target.value)}
                      placeholder={field.placeholder}
                      aria-invalid={Boolean(fieldError(field.id))}
                      className={`${inputBase} mt-1 tabular-nums ${fieldError(field.id) ? "border-safety-ink" : "border-charcoal/25"}`}
                    />
                    {fieldError(field.id) ? (
                      <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError(field.id)}</p>
                    ) : null}
                  </div>
                ))}
              </div>
              <p className="mt-2 flex items-start gap-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
                <Info aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
                Leave a value empty when the datasheet does not state it. SpareAid never invents a dimension.
                Missing attributes can put a candidate in T4 (unverified), and a request without dimensions cannot reach T1.
              </p>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="manufacturer" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                  Manufacturer <span className="text-charcoal/35">(optional)</span>
                </label>
                <input id="manufacturer" value={values.manufacturer} onChange={(e) => setField("manufacturer", e.target.value)} placeholder="Any manufacturer" autoComplete="off" aria-invalid={Boolean(fieldError("manufacturer"))} className={`${inputBase} mt-2 ${fieldError("manufacturer") ? "border-safety-ink" : "border-charcoal/25"}`} />
                {fieldError("manufacturer") ? <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError("manufacturer")}</p> : null}
              </div>
              <div>
                <label htmlFor="quantity" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                  Required quantity <span className="text-safety-ink">*</span>
                </label>
                <input id="quantity" inputMode="numeric" value={values.quantity} onChange={(e) => setField("quantity", e.target.value)} aria-invalid={Boolean(fieldError("quantity"))} className={`${inputBase} mt-2 tabular-nums ${fieldError("quantity") ? "border-safety-ink" : "border-charcoal/25"}`} />
                {fieldError("quantity") ? <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError("quantity")}</p> : null}
              </div>
              <div>
                <label htmlFor="urgency" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">Urgency <span className="text-safety-ink">*</span></label>
                <select id="urgency" value={values.urgency} onChange={(e) => setField("urgency", e.target.value)} className={`${inputBase} mt-2 border-charcoal/25 appearance-none`}>
                  <option value="LINE_STOPPED">Line stopped</option>
                  <option value="PLANNED_MAINTENANCE">Planned maintenance</option>
                  <option value="STOCK_TOP_UP">Stock top-up</option>
                </select>
              </div>
              <div>
                <label htmlFor="machineLine" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">Machine / line <span className="text-charcoal/35">(optional)</span></label>
                <input id="machineLine" value={values.machineLine} onChange={(e) => setField("machineLine", e.target.value)} placeholder="Example: Line 4" autoComplete="off" className={`${inputBase} mt-2 border-charcoal/25`} />
                {fieldError("machineLine") ? <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError("machineLine")}</p> : null}
              </div>
            </div>

            <div>
              <label htmlFor="notes" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">Additional notes</label>
              <textarea id="notes" rows={3} value={values.notes} onChange={(e) => setField("notes", e.target.value)} placeholder="Machine, duty or what the old part was doing." className={`${inputBase} mt-2 border-charcoal/25`} />
              <p className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/35">Do not add personal data.</p>
              {fieldError("notes") ? <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError("notes")}</p> : null}
            </div>

            <div className="grid gap-4 border-t border-charcoal/10 pt-4 sm:grid-cols-2">
              <div>
                <label htmlFor="requesterEmail" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                  Your email <span className="text-safety-ink">*</span>
                </label>
                <input id="requesterEmail" type="email" value={values.requesterEmail} onChange={(e) => setField("requesterEmail", e.target.value)} placeholder="name@plant.example" autoComplete="email" aria-invalid={Boolean(fieldError("requesterEmail"))} className={`${inputBase} mt-2 ${fieldError("requesterEmail") ? "border-safety-ink" : "border-charcoal/25"}`} />
                <p className="mt-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35">
                  Sign-in does not exist yet. The email identifies the requester and is recorded in the audit log. Do not use it as proof of identity.
                </p>
                {fieldError("requesterEmail") ? <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError("requesterEmail")}</p> : null}
              </div>
              <div>
                <label htmlFor="requesterName" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">Your name <span className="text-charcoal/35">(optional)</span></label>
                <input id="requesterName" value={values.requesterName} onChange={(e) => setField("requesterName", e.target.value)} placeholder="Optional" autoComplete="name" className={`${inputBase} mt-2 border-charcoal/25`} />
                {fieldError("requesterName") ? <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{fieldError("requesterName")}</p> : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 bg-ivory/40 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <button type="button" onClick={clearForm} className="font-mono text-[9px] uppercase tracking-label text-charcoal/50 underline decoration-charcoal/25 underline-offset-4 hover:text-charcoal">Clear form</button>
              <button type="button" onClick={loadExample} className="font-mono text-[9px] uppercase tracking-label text-charcoal/50 underline decoration-charcoal/25 underline-offset-4 hover:text-charcoal">Load example 6205-2RS</button>
            </div>
            <button type="submit" disabled={pending} className={btn.solid}>
              {pending ? "Saving request" : "Find matches"}
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        </form>

        <DemoNote className="mt-3">
          Submitting saves the request to PostgreSQL and opens its real match results. If saving fails, the error is shown and nothing is matched.
        </DemoNote>
      </div>

      <aside className="space-y-4 lg:col-span-5 xl:col-span-4">
        <Panel title="Request checklist" meta="What the rules need" bodyClassName="p-0">
          <ol className="divide-y divide-charcoal/10">
            {[
              { id: "01", title: "Designation", copy: "The full marking, including seal and suffix. This drives the base check." },
              { id: "02", title: "Dimensions", copy: "Bore, outer diameter and width in mm. Leave empty if not stated. Missing values can lead to T4." },
              { id: "03", title: "Quantity and urgency", copy: "Pieces needed now, and how urgent the stop is." },
              { id: "04", title: "Source", copy: "A cross-reference needs a cited document. Similar names are not enough." },
            ].map((item) => (
              <li key={item.id} className="flex gap-3 px-4 py-3.5">
                <span className="font-mono text-[9px] tracking-label text-safety-ink">{item.id}</span>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-label text-charcoal">{item.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-charcoal/55">{item.copy}</p>
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel title="What happens next" meta="Live sequence" bodyClassName="p-0">
          <ol className="divide-y divide-charcoal/10">
            {[
              ["Request saved", "Designation, dimensions and quantity go to PostgreSQL with an audit row."],
              ["Rules check", "MA-1.2 compares every stated attribute. Missing data is never guessed."],
              ["Tier the candidates", "T1 exact, T2 only with cited evidence, T3 needs your acknowledgement."],
            ].map(([title, copy], index) => (
              <li key={title} className="flex gap-3 px-4 py-3">
                <span className="font-mono text-[9px] tracking-label text-charcoal/35">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <p className="text-[12px] text-charcoal">{title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-charcoal/50">{copy}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="border-t border-charcoal/15 px-4 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35">
            Tiers come from fixed rules, not a model score. No stock is reserved here.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
