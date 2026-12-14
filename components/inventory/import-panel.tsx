"use client";

import { useState } from "react";
import {
  ClipboardPaste,
  FileSpreadsheet,
  Plus,
  UploadCloud,
  X,
} from "lucide-react";
import { btn } from "@/components/app/button-styles";

type Entry = "excel" | "paste" | "manual" | null;

export function ImportPanel() {
  const [entry, setEntry] = useState<Entry>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pasteValue, setPasteValue] = useState("");
  const [manualNote, setManualNote] = useState<string | null>(null);

  const options: { id: Exclude<Entry, null>; label: string; icon: typeof Plus }[] = [
    { id: "excel", label: "Upload Excel", icon: FileSpreadsheet },
    { id: "paste", label: "Paste inventory", icon: ClipboardPaste },
    { id: "manual", label: "Add manually", icon: Plus },
  ];

  return (
    <div className="border border-charcoal/15 bg-white">
      <div className="flex flex-wrap items-center gap-2 px-3 py-3 sm:px-4">
        <p className="mr-1 font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          Add records
        </p>
        {options.map((option) => {
          const Icon = option.icon;
          const active = entry === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setEntry(active ? null : option.id)}
              aria-expanded={active}
              className={`inline-flex items-center gap-2 border px-2.5 py-2 font-mono text-[9px] uppercase tracking-label transition-colors ${
                active
                  ? "border-charcoal bg-charcoal text-ivory"
                  : "border-charcoal/20 text-charcoal/65 hover:border-charcoal hover:text-charcoal"
              }`}
            >
              <Icon aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
              {option.label}
            </button>
          );
        })}
        <span className="ml-auto font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          Demo · nothing is uploaded or saved
        </span>
      </div>

      {entry ? (
        <div className="border-t border-charcoal/15 bg-ivory/50 px-3 py-3 sm:px-4">
          <div className="flex items-start justify-between gap-3">
            <p className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
              {entry === "excel" &&
                "Select a file to check the entry point. The file is not read, parsed or sent."}
              {entry === "paste" &&
                "Paste a list of designations and quantities. The text is not parsed in this demo."}
              {entry === "manual" &&
                "Add one record. The form validates, but the record is not stored."}
            </p>
            <button
              type="button"
              onClick={() => setEntry(null)}
              aria-label="Close add-records panel"
              className="flex h-6 w-6 shrink-0 items-center justify-center border border-charcoal/20 text-charcoal/55 hover:text-charcoal"
            >
              <X aria-hidden="true" className="h-3 w-3" />
            </button>
          </div>

          {entry === "excel" ? (
            <div className="mt-2.5">
              {fileName ? (
                <div className="flex items-center justify-between gap-3 border border-charcoal/20 bg-white px-3 py-2">
                  <span className="truncate font-mono text-[9px] uppercase tracking-label">
                    {fileName}
                  </span>
                  <span className="shrink-0 font-mono text-[8px] uppercase tracking-label text-charcoal/40">
                    Not read
                  </span>
                </div>
              ) : null}
              <label
                htmlFor="inventory-file"
                className="mt-2 inline-flex cursor-pointer items-center gap-2 border border-dashed border-charcoal/35 bg-white px-3 py-2.5 font-mono text-[9px] uppercase tracking-label text-charcoal/70 hover:border-charcoal/60"
              >
                <UploadCloud aria-hidden="true" className="h-3.5 w-3.5" />
                Select .xlsx or .csv
                <input
                  id="inventory-file"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="sr-only"
                  onChange={(event) =>
                    setFileName(event.target.files?.[0]?.name ?? null)
                  }
                />
              </label>
            </div>
          ) : null}

          {entry === "paste" ? (
            <div className="mt-2.5">
              <label
                htmlFor="inventory-paste"
                className="font-mono text-[8px] uppercase tracking-label text-charcoal/45"
              >
                Inventory text
              </label>
              <textarea
                id="inventory-paste"
                rows={3}
                value={pasteValue}
                onChange={(event) => setPasteValue(event.target.value)}
                placeholder={"6205-2RS  5  bin A-03-02\n6308-2Z  12  bin A-04-01"}
                className="mt-1.5 w-full border border-charcoal/25 bg-white px-3 py-2 font-mono text-[11px] text-charcoal placeholder:text-charcoal/30 focus:border-charcoal focus:outline-none"
              />
              <p className="mt-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
                {pasteValue.trim() ? "Demo text captured. No rows created." : "No text yet."}
              </p>
            </div>
          ) : null}

          {entry === "manual" ? (
            <div className="mt-2.5">
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  { id: "manual-designation", label: "Designation", placeholder: "6205-2RS" },
                  { id: "manual-qty", label: "Quantity", placeholder: "5" },
                  { id: "manual-bin", label: "Bin", placeholder: "A-03-02" },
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
                      placeholder={field.placeholder}
                      className="mt-1 w-full border border-charcoal/25 bg-white px-2.5 py-2 font-mono text-[11px] uppercase text-charcoal placeholder:normal-case placeholder:text-charcoal/30 focus:border-charcoal focus:outline-none"
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  setManualNote(
                    "Checked the fields. This demo does not store the record.",
                  )
                }
                className={`${btn.dark} mt-2 px-3 py-2 text-[9px]`}
              >
                Save record
              </button>
              {manualNote ? (
                <p
                  role="status"
                  className="mt-2 border border-charcoal/15 bg-white px-2.5 py-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/50"
                >
                  {manualNote}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
