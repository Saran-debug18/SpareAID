"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, FileSpreadsheet, Info, Paperclip, Plus, X } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { Panel } from "@/components/app/panel";
import { DemoNote } from "@/components/app/empty-state";

type Mode = "manual" | "paste" | "sheet";

type Values = {
  designation: string;
  manufacturer: string;
  quantity: string;
  seal: string;
  clearance: string;
  suffix: string;
  notes: string;
};

const emptyValues: Values = {
  designation: "",
  manufacturer: "",
  quantity: "4",
  seal: "",
  clearance: "",
  suffix: "",
  notes: "",
};

const exampleDescription =
  "6205-2RS, need 4, production line stopped. Sealed both sides, normal clearance.";

const modes: { id: Mode; label: string; icon: typeof Plus }[] = [
  { id: "manual", label: "Manual entry", icon: Plus },
  { id: "paste", label: "Paste description", icon: Paperclip },
  { id: "sheet", label: "Spreadsheet", icon: FileSpreadsheet },
];

const inputBase =
  "w-full border bg-white px-3 py-2.5 text-[13px] text-charcoal placeholder:text-charcoal/30 focus:outline-none focus:ring-0";

function normalizeDesignation(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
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
  }

  const quantity = Number(values.quantity);
  if (!values.quantity.trim()) {
    errors.quantity = "Enter the required quantity.";
  } else if (!Number.isInteger(quantity) || quantity < 1) {
    errors.quantity = "Enter a whole number, 1 or more.";
  } else if (quantity > 500) {
    errors.quantity = "For this demo, enter 500 pieces or fewer.";
  }

  if (values.manufacturer.length > 60) {
    errors.manufacturer = "Keep the manufacturer name under 60 characters.";
  }

  return errors;
}

export function RequestForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("manual");
  const [values, setValues] = useState<Values>(emptyValues);
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [demoFillUsed, setDemoFillUsed] = useState(false);
  const [pending, setPending] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  const normalized = normalizeDesignation(values.designation);
  const errorCount = Object.keys(errors).length;

  const liveErrors = useMemo(
    () => (submitAttempted ? errors : {}),
    [errors, submitAttempted],
  );

  function setField(field: keyof Values, value: string) {
    setValues((current) => {
      const next = { ...current, [field]: value };
      if (submitAttempted) setErrors(validate(next));
      return next;
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validate(values);
    setErrors(nextErrors);
    setSubmitAttempted(true);

    if (Object.keys(nextErrors).length > 0) {
      window.requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }

    setPending(true);
    window.setTimeout(() => {
      router.push(`/requests/SR-2418/matches?from=${encodeURIComponent(normalized)}`);
    }, 450);
  }

  function loadDemoFill() {
    setValues((current) => ({
      ...current,
      designation: "6205-2RS",
      quantity: "4",
      notes: "Production line stopped. Need 4 pieces as soon as possible.",
    }));
    setPasteText(exampleDescription);
    setDemoFillUsed(true);
    setErrors({});
  }

  function clearForm() {
    setValues(emptyValues);
    setErrors({});
    setSubmitAttempted(false);
    setPasteText("");
    setFileName(null);
    setDemoFillUsed(false);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="lg:col-span-7 xl:col-span-8">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="border border-charcoal/15 bg-white"
        >
          <div
            role="tablist"
            aria-label="Input method"
            className="flex flex-wrap border-b border-charcoal/15"
          >
            {modes.map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(item.id)}
                  className={`flex flex-1 items-center justify-center gap-2 border-charcoal/15 px-3 py-3 font-mono text-[9px] uppercase tracking-label transition-colors sm:text-[10px] ${
                    active
                      ? "bg-charcoal text-ivory"
                      : "bg-white text-charcoal/55 hover:text-charcoal"
                  } ${item.id !== "manual" ? "border-l" : ""}`}
                >
                  <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5">
            <p className="font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
              {mode === "manual" &&
                "Type the designation. Rules check the envelope before any holder is asked."}
              {mode === "paste" &&
                "Paste a shop-floor description or a message. Demo only: no text analysis runs."}
              {mode === "sheet" &&
                "Select a file to see the import placeholder. Demo only: the file is not read."}
            </p>
          </div>

          {mode === "paste" ? (
            <div className="border-b border-charcoal/15 px-4 py-4 sm:px-5">
              <label
                htmlFor="description"
                className="font-mono text-[9px] uppercase tracking-label text-charcoal/55"
              >
                Description
              </label>
              <textarea
                id="description"
                rows={3}
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                placeholder={exampleDescription}
                className={`${inputBase} mt-2 border-charcoal/25`}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                  Nothing is extracted from this text in the demo.
                </p>
                <button type="button" onClick={loadDemoFill} className={btn.outline + " px-3 py-1.5"}>
                  Load fixed example
                </button>
              </div>
              {demoFillUsed ? (
                <p className="mt-2 flex items-start gap-2 border border-safety-ink/35 bg-safety/[0.06] px-2.5 py-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/70">
                  <Info aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 text-safety-ink" />
                  Fields filled from the fixed example. This is not an AI extraction.
                </p>
              ) : null}
            </div>
          ) : null}

          {mode === "sheet" ? (
            <div className="border-b border-charcoal/15 px-4 py-4 sm:px-5">
              {fileName ? (
                <div className="flex items-center justify-between gap-3 border border-charcoal/20 bg-ivory/60 px-3 py-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <FileSpreadsheet aria-hidden="true" className="h-4 w-4 shrink-0 text-charcoal/50" />
                    <span className="truncate font-mono text-[10px] uppercase tracking-label">
                      {fileName}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFileName(null)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center border border-charcoal/20 text-charcoal/60 hover:text-charcoal"
                    aria-label="Remove selected file"
                  >
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <label
                  htmlFor="sheet"
                  className="flex cursor-pointer flex-col items-center justify-center border border-dashed border-charcoal/30 bg-ivory/40 px-4 py-6 text-center transition-colors hover:border-charcoal/60 hover:bg-ivory"
                >
                  <FileSpreadsheet aria-hidden="true" className="h-6 w-6 text-charcoal/40" />
                  <span className="mt-2 font-mono text-[10px] uppercase tracking-label text-charcoal">
                    Select inventory or request file
                  </span>
                  <span className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                    .xlsx or .csv · placeholder only
                  </span>
                  <input
                    id="sheet"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      setFileName(file ? file.name : null);
                    }}
                  />
                </label>
              )}
              <p className="mt-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
                No upload, parse or preview runs. Include the designation and quantity
                fields below for this demo request.
              </p>
            </div>
          ) : null}

          <div className="space-y-4 px-4 py-5 sm:px-5">
            {submitAttempted && errorCount > 0 ? (
              <div
                ref={summaryRef}
                tabIndex={-1}
                role="alert"
                className="border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5"
              >
                <p className="font-mono text-[9px] uppercase tracking-label text-safety-ink">
                  {errorCount} field{errorCount === 1 ? " needs" : "s need"} attention
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-charcoal/70">
                  Correct the marked fields, then select FIND MATCHES again.
                </p>
              </div>
            ) : null}

            <div>
              <div className="flex items-baseline justify-between gap-3">
                <label
                  htmlFor="designation"
                  className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
                >
                  Part designation <span className="text-safety-ink">*</span>
                </label>
                <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                  Required
                </span>
              </div>
              <input
                id="designation"
                name="designation"
                value={values.designation}
                onChange={(event) => setField("designation", event.target.value)}
                onBlur={() => {
                  if (submitAttempted) setErrors(validate(values));
                }}
                placeholder="6205-2RS"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={Boolean(liveErrors.designation)}
                aria-describedby={
                  liveErrors.designation ? "designation-error" : "designation-help"
                }
                className={`${inputBase} mt-2 font-mono uppercase tracking-wide ${
                  liveErrors.designation ? "border-safety-ink" : "border-charcoal/25"
                }`}
              />
              {liveErrors.designation ? (
                <p
                  id="designation-error"
                  className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink"
                >
                  {liveErrors.designation}
                </p>
              ) : (
                <p
                  id="designation-help"
                  className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/35"
                >
                  The marking on the old part is the best input.
                </p>
              )}

              {normalized.length >= 3 ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border border-charcoal/15 bg-ivory/70 px-2.5 py-2">
                  <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                    Normalized value
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                    {normalized}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="manufacturer"
                  className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
                >
                  Manufacturer <span className="text-charcoal/35">(optional)</span>
                </label>
                <input
                  id="manufacturer"
                  value={values.manufacturer}
                  onChange={(event) => setField("manufacturer", event.target.value)}
                  placeholder="Any manufacturer"
                  autoComplete="off"
                  aria-invalid={Boolean(liveErrors.manufacturer)}
                  aria-describedby={
                    liveErrors.manufacturer ? "manufacturer-error" : undefined
                  }
                  className={`${inputBase} mt-2 ${
                    liveErrors.manufacturer ? "border-safety-ink" : "border-charcoal/25"
                  }`}
                />
                {liveErrors.manufacturer ? (
                  <p
                    id="manufacturer-error"
                    className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink"
                  >
                    {liveErrors.manufacturer}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="quantity"
                  className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
                >
                  Required quantity <span className="text-safety-ink">*</span>
                </label>
                <input
                  id="quantity"
                  inputMode="numeric"
                  value={values.quantity}
                  onChange={(event) => setField("quantity", event.target.value)}
                  aria-invalid={Boolean(liveErrors.quantity)}
                  aria-describedby={liveErrors.quantity ? "quantity-error" : undefined}
                  className={`${inputBase} mt-2 tabular-nums ${
                    liveErrors.quantity ? "border-safety-ink" : "border-charcoal/25"
                  }`}
                />
                {liveErrors.quantity ? (
                  <p
                    id="quantity-error"
                    className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink"
                  >
                    {liveErrors.quantity}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="seal"
                  className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
                >
                  Seal / shield configuration
                </label>
                <select
                  id="seal"
                  value={values.seal}
                  onChange={(event) => setField("seal", event.target.value)}
                  className={`${inputBase} mt-2 border-charcoal/25 appearance-none`}
                >
                  <option value="">Not specified</option>
                  <option value="2rs">2RS — contact seal, both sides</option>
                  <option value="2z">2Z — metal shield, both sides</option>
                  <option value="rs">RS — seal, one side</option>
                  <option value="open">Open</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="clearance"
                  className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
                >
                  Clearance class
                </label>
                <select
                  id="clearance"
                  value={values.clearance}
                  onChange={(event) => setField("clearance", event.target.value)}
                  className={`${inputBase} mt-2 border-charcoal/25 appearance-none`}
                >
                  <option value="">Not specified</option>
                  <option value="cn">CN — normal</option>
                  <option value="c3">C3 — increased</option>
                  <option value="c4">C4 — large</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="suffix"
                className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
              >
                Cage or other suffix
              </label>
              <input
                id="suffix"
                value={values.suffix}
                onChange={(event) => setField("suffix", event.target.value)}
                placeholder="Example: /C3, TN9, J20"
                autoComplete="off"
                className={`${inputBase} mt-2 border-charcoal/25`}
              />
            </div>

            <div>
              <label
                htmlFor="notes"
                className="font-mono text-[9px] uppercase tracking-label text-charcoal/60"
              >
                Additional notes
              </label>
              <textarea
                id="notes"
                rows={3}
                value={values.notes}
                onChange={(event) => setField("notes", event.target.value)}
                placeholder="Machine, duty, urgency or what the old part was doing."
                className={`${inputBase} mt-2 border-charcoal/25`}
              />
              <p className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                Do not add personal data. This demo stores nothing.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/15 bg-ivory/40 px-4 py-4 sm:px-5">
            <div>
              <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
                {mode === "sheet" && fileName ? `File noted: ${fileName}` : "Demo request"}
              </p>
              <button
                type="button"
                onClick={clearForm}
                className="mt-1 font-mono text-[9px] uppercase tracking-label text-charcoal/50 underline decoration-charcoal/25 underline-offset-4 hover:text-charcoal"
              >
                Clear form
              </button>
            </div>
            <button type="submit" disabled={pending} className={btn.solid}>
              {pending ? "Opening demo matches" : "Find matches"}
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        </form>

        <DemoNote className="mt-3">
          Submitting opens a fixed demo match set for SR-2418. No supplier is contacted
          and no database is queried.
        </DemoNote>
      </div>

      <aside className="space-y-4 lg:col-span-5 xl:col-span-4">
        <Panel title="Request checklist" meta="What the rules need" bodyClassName="p-0">
          <ol className="divide-y divide-charcoal/10">
            {[
              {
                id: "01",
                title: "Designation",
                copy: "The full marking, including seal and suffix. This drives the envelope check.",
              },
              {
                id: "02",
                title: "Quantity",
                copy: "Pieces needed now. A holder below this number cannot fill the request alone.",
              },
              {
                id: "03",
                title: "Interface",
                copy: "Sealing and clearance change the duty. State them if you know them.",
              },
              {
                id: "04",
                title: "Source",
                copy: "A cross-reference needs a cited document. Similar names are not enough.",
              },
            ].map((item) => (
              <li key={item.id} className="flex gap-3 px-4 py-3.5">
                <span className="font-mono text-[9px] tracking-label text-safety-ink">
                  {item.id}
                </span>
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                    {item.title}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-charcoal/55">
                    {item.copy}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel title="What happens next" meta="Demo sequence" bodyClassName="p-0">
          <ol className="divide-y divide-charcoal/10">
            {[
              ["Rules check", "Envelope, duty, interface and traceability run in order."],
              ["Tier the candidates", "Exact first, then cited cross-reference, then qualified."],
              ["Ask holders", "A person checks the shelf. The answer carries a time."],
            ].map(([title, copy], index) => (
              <li key={title} className="flex gap-3 px-4 py-3">
                <span className="font-mono text-[9px] tracking-label text-charcoal/35">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <p className="text-[12px] text-charcoal">{title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-charcoal/50">
                    {copy}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <p className="border-t border-charcoal/15 px-4 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35">
            Illustrative workflow. Tiers are assigned by fixed rules, not by a model
            score.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
