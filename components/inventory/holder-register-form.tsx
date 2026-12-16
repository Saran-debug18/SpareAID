"use client";

import { useState } from "react";
import { ArrowRight, KeyRound } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { Panel } from "@/components/app/panel";
import { sendJson } from "~/lib/client-api";
import type { HolderSummary } from "@/components/inventory/types";

const inputBase =
  "w-full border bg-white px-3 py-2.5 text-[13px] text-charcoal placeholder:text-charcoal/30 focus:outline-none border-charcoal/25";

type Values = {
  code: string;
  name: string;
  contactName: string;
  contactEmail: string;
  phone: string;
  area: string;
  city: string;
  country: string;
  adminToken: string;
};

const empty: Values = {
  code: "", name: "", contactName: "", contactEmail: "", phone: "",
  area: "", city: "", country: "", adminToken: "",
};

function validate(v: Values, requireToken = true): Partial<Record<keyof Values, string>> {
  const errors: Partial<Record<keyof Values, string>> = {};
  if (!/^[A-Za-z]{2}-\d{4}$/.test(v.code.trim())) {
    errors.code = "Use the format AA-0000, for example DE-0722.";
  }
  if (v.name.trim().length < 2) errors.name = "Enter the holder name.";
  if (v.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contactEmail.trim())) {
    errors.contactEmail = "Enter a valid email address.";
  }
  if (v.phone.trim() && !/^[+0-9][0-9 ()-]{5,39}$/.test(v.phone.trim())) {
    errors.phone = "Enter a valid phone number.";
  }
  if (v.country.trim() && v.country.trim().length !== 2) {
    errors.country = "Use the two-letter country code, for example DE.";
  }
  if (requireToken && !v.adminToken.trim()) {
    errors.adminToken = "Enter the admin token. Without it the server refuses registration.";
  }
  return errors;
}

export function HolderRegisterForm({
  holders,
  onRegistered,
  adminSession = false,
}: {
  holders: HolderSummary[];
  onRegistered: () => void;
  adminSession?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function setField<K extends keyof Values>(field: K, value: Values[K]) {
    setValues((c) => {
      const next = { ...c, [field]: value };
      if (submitted) setErrors(validate(next, !adminSession));
      return next;
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = validate(values, !adminSession);
    setErrors(next);
    setSubmitted(true);
    setApiError(null);
    if (Object.keys(next).length > 0) return;

    setPending(true);
    const result = await sendJson<HolderSummary>(
      "/api/holders",
      "POST",
      {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        ...(values.contactName.trim() ? { contactName: values.contactName.trim() } : {}),
        ...(values.contactEmail.trim() ? { contactEmail: values.contactEmail.trim() } : {}),
        ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
        ...(values.area.trim() ? { area: values.area.trim() } : {}),
        ...(values.city.trim() ? { city: values.city.trim() } : {}),
        ...(values.country.trim() ? { country: values.country.trim().toUpperCase() } : {}),
      },
      adminSession ? {} : { "x-admin-token": values.adminToken.trim() },
    );
    setPending(false);

    if (!result.ok) {
      setApiError(result.message);
      setErrors((c) => ({ ...c, ...result.fields }));
      return;
    }
    setDone(`Holder ${result.data.code} registered. It now appears in the holder list and can take stock records.`);
    setValues(empty);
    setSubmitted(false);
    onRegistered();
  }

  const fields: { id: keyof Values; label: string; placeholder?: string; required?: boolean }[] = [
    { id: "code", label: "Holder code", placeholder: "DE-0722", required: true },
    { id: "name", label: "Holder name", placeholder: "Example Depot GmbH", required: true },
    { id: "contactName", label: "Contact name (private, never shown in lists)" },
    { id: "contactEmail", label: "Contact email (private, never shown in lists)" },
    { id: "phone", label: "Phone (private)" },
    { id: "area", label: "Area" },
    { id: "city", label: "City" },
    { id: "country", label: "Country code", placeholder: "DE" },
  ];

  return (
    <Panel
      title="Holders"
      meta={`${holders.length} registered · public fields only`}
      action={
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`${btn.outline} px-3 py-1.5`}>
          {open ? "Close" : "Register holder"}
        </button>
      }
      bodyClassName="p-0"
    >
      <div className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-2.5 sm:px-5">
        {holders.length === 0 ? (
          <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">No holder registered yet.</p>
        ) : holders.map((h) => (
          <span key={h.id} className="font-mono text-[10px] uppercase tracking-label text-charcoal/65">
            {h.code} · {h.name}
            <span className={h.active ? "text-charcoal/35" : " text-safety-ink"}>{h.active ? " · active" : " · inactive"}</span>
            {h._count ? <span className="text-charcoal/35"> · {h._count.inventory} records</span> : null}
          </span>
        ))}
      </div>

      {done ? (
        <p role="status" className="border-t border-charcoal/10 bg-ivory/60 px-4 py-2.5 font-mono text-[9px] uppercase tracking-label text-charcoal/60 sm:px-5">{done}</p>
      ) : null}

      {open ? (
        <form onSubmit={handleSubmit} noValidate className="border-t border-charcoal/15 px-4 py-4 sm:px-5">
          <p className="mb-3 flex items-start gap-2 border border-safety-ink/35 bg-safety/[0.06] px-3 py-2.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/70">
            <KeyRound aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-safety-ink" />
            Holder registration is an administrative operation. The server accepts it only from an
            authenticated ADMIN session{adminSession ? " (you are signed in as ADMIN)" : " or the ADMIN_TOKEN header"}.
            Contact details are stored but never returned by the holder list.
          </p>
          {apiError ? (
            <p role="alert" className="mb-3 border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/70">
              {apiError}
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {fields.map((field) => (
              <div key={field.id}>
                <label htmlFor={`holder-${field.id}`} className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                  {field.label} {field.required ? <span className="text-safety-ink">*</span> : null}
                </label>
                <input
                  id={`holder-${field.id}`}
                  value={values[field.id]}
                  onChange={(e) => setField(field.id, e.target.value)}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  aria-invalid={Boolean(submitted && errors[field.id])}
                  className={`${inputBase} mt-2 ${submitted && errors[field.id] ? "border-safety-ink" : ""}`}
                />
                {submitted && errors[field.id] ? (
                  <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{errors[field.id]}</p>
                ) : null}
              </div>
            ))}
          </div>
          {!adminSession ? (
            <div className="mt-4 max-w-md">
              <label htmlFor="holder-adminToken" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                Admin token <span className="text-safety-ink">*</span>
              </label>
              <input
                id="holder-adminToken"
                type="password"
                value={values.adminToken}
                onChange={(e) => setField("adminToken", e.target.value)}
                autoComplete="off"
                aria-invalid={Boolean(submitted && errors.adminToken)}
                className={`${inputBase} mt-2 ${submitted && errors.adminToken ? "border-safety-ink" : ""}`}
              />
              {submitted && errors.adminToken ? (
                <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{errors.adminToken}</p>
              ) : null}
            </div>
          ) : null}
          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={pending} className={btn.solid}>
              {pending ? "Registering" : "Register holder"}
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        </form>
      ) : null}
    </Panel>
  );
}
