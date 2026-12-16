"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, MailCheck } from "lucide-react";
import { btn } from "@/components/app/button-styles";

const inputBase =
  "w-full border bg-white px-3 py-2.5 text-[13px] text-charcoal placeholder:text-charcoal/30 focus:outline-none";

type Mode = "login" | "signup";

type Values = {
  name: string;
  email: string;
  password: string;
};

function validate(mode: Mode, values: Values): Partial<Record<keyof Values, string>> {
  const errors: Partial<Record<keyof Values, string>> = {};
  const email = values.email.trim();

  if (mode === "signup") {
    if (values.name.trim().length < 2) {
      errors.name = "Enter your name (2 characters or more).";
    } else if (values.name.trim().length > 160) {
      errors.name = "The name can have at most 160 characters.";
    }
  }

  if (!email) {
    errors.email = "Enter your email address.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "Enter a valid email address.";
  } else if (email.length > 320) {
    errors.email = "The email address is too long.";
  }

  if (!values.password) {
    errors.password = "Enter your password.";
  } else if (mode === "signup") {
    if (values.password.length < 8) {
      errors.password = "The password needs at least 8 characters.";
    } else if (values.password.length > 72) {
      errors.password = "The password can have at most 72 characters.";
    } else if (!/[A-Za-z]/.test(values.password) || !/[0-9]/.test(values.password)) {
      errors.password = "Use at least one letter and one number.";
    }
  }

  return errors;
}

export function AuthForm({ mode, nextPath = "/dashboard" }: { mode: Mode; nextPath?: string }) {
  const router = useRouter();
  const [values, setValues] = useState<Values>({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const shown = submitted ? errors : {};

  function setField(field: keyof Values, value: string) {
    setValues((current) => {
      const next = { ...current, [field]: value };
      if (submitted) setErrors(validate(mode, next));
      return next;
    });
    setApiError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validate(mode, values);
    setErrors(nextErrors);
    setSubmitted(true);
    setApiError(null);
    setNotice(null);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? { email: values.email.trim().toLowerCase(), password: values.password }
          : {
              name: values.name.trim(),
              email: values.email.trim().toLowerCase(),
              password: values.password,
            };

      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null);

      if (!response.ok || !body || body.data === null) {
        const details = Array.isArray(body?.error?.details)
          ? (body.error.details as { path?: string; message?: string }[])
          : [];
        const fieldErrors: Partial<Record<keyof Values, string>> = {};
        for (const detail of details) {
          if (
            (detail.path === "name" || detail.path === "email" || detail.path === "password") &&
            typeof detail.message === "string"
          ) {
            fieldErrors[detail.path] = detail.message;
          }
        }
        setErrors((current) => ({ ...current, ...fieldErrors }));
        setApiError(
          body?.error?.message ??
            "The server did not accept the request. Nothing was saved.",
        );
        return;
      }

      if (mode === "login") {
        router.replace(nextPath);
        router.refresh();
        return;
      }

      if (body.data.signedIn) {
        router.replace("/dashboard");
        router.refresh();
        return;
      }

      setNotice(
        body.data.message ??
          "Account created. Check your email for the confirmation link, then sign in.",
      );
      setValues((current) => ({ ...current, password: "" }));
      setSubmitted(false);
    } catch {
      setApiError("The authentication service could not be reached. Try again.");
    } finally {
      setPending(false);
    }
  }

  const waitingForEmail = notice !== null;

  return (
    <div>
      <div className="border-b border-charcoal/15 px-5 py-5 sm:px-7">
        <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          {mode === "login" ? "Account access" : "Create an engineer account"}
        </p>
        <h2 className="mt-2 font-display text-2xl uppercase leading-none tracking-wide sm:text-3xl">
          {mode === "login" ? "Sign in" : "Register"}
        </h2>
        <p className="mt-2 text-[12px] leading-relaxed text-charcoal/55">
          {mode === "login"
            ? "Use the email and password of your SpareAid account."
            : "New accounts start as maintenance engineers. An administrator links holder accounts to a holder."}
        </p>
      </div>

      {waitingForEmail ? (
        <div className="px-5 py-6 sm:px-7">
          <div role="status" className="flex items-start gap-3 border border-safety-ink/40 bg-safety/[0.07] px-3 py-3">
            <MailCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-safety-ink" />
            <div>
              <p className="font-mono text-[9px] uppercase tracking-label text-safety-ink">
                Check your inbox
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-charcoal/70">{notice}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/login" className={btn.dark}>
              Go to sign in
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4 px-5 py-6 sm:px-7">
          {apiError ? (
            <p
              role="alert"
              className="border border-safety-ink/45 bg-safety/[0.07] px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/70"
            >
              {apiError}
            </p>
          ) : null}

          {mode === "signup" ? (
            <div>
              <label htmlFor="auth-name" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
                Name <span className="text-safety-ink">*</span>
              </label>
              <input
                id="auth-name"
                name="name"
                value={values.name}
                onChange={(event) => setField("name", event.target.value)}
                autoComplete="name"
                placeholder="Your name"
                aria-invalid={Boolean(shown.name)}
                className={`${inputBase} mt-2 ${shown.name ? "border-safety-ink" : "border-charcoal/25"}`}
              />
              {shown.name ? (
                <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{shown.name}</p>
              ) : null}
            </div>
          ) : null}

          <div>
            <label htmlFor="auth-email" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
              Email <span className="text-safety-ink">*</span>
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              value={values.email}
              onChange={(event) => setField("email", event.target.value)}
              autoComplete="email"
              placeholder="name@plant.example"
              aria-invalid={Boolean(shown.email)}
              className={`${inputBase} mt-2 ${shown.email ? "border-safety-ink" : "border-charcoal/25"}`}
            />
            {shown.email ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{shown.email}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="auth-password" className="font-mono text-[9px] uppercase tracking-label text-charcoal/60">
              Password <span className="text-safety-ink">*</span>
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              value={values.password}
              onChange={(event) => setField("password", event.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              aria-invalid={Boolean(shown.password)}
              className={`${inputBase} mt-2 ${shown.password ? "border-safety-ink" : "border-charcoal/25"}`}
            />
            {shown.password ? (
              <p className="mt-1.5 font-mono text-[9px] uppercase tracking-label text-safety-ink">{shown.password}</p>
            ) : (
              <p className="mt-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
                {mode === "signup"
                  ? "At least 8 characters with one letter and one number. Supabase Auth stores the password, never our database."
                  : "The password is checked by Supabase Auth. It is never stored in the SpareAid database."}
              </p>
            )}
          </div>

          <button type="submit" disabled={pending} className={`${btn.solid} w-full sm:w-auto`}>
            {pending
              ? mode === "login"
                ? "Signing in"
                : "Creating account"
              : mode === "login"
                ? "Sign in"
                : "Create account"}
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
          </button>

          <p className="border-t border-charcoal/10 pt-4 text-[12px] leading-relaxed text-charcoal/55">
            {mode === "login" ? (
              <>
                No account yet?{" "}
                <Link href="/signup" className="font-mono text-[10px] uppercase tracking-label text-safety-ink underline underline-offset-4">
                  Create one
                </Link>
              </>
            ) : (
              <>
                Already registered?{" "}
                <Link href="/login" className="font-mono text-[10px] uppercase tracking-label text-safety-ink underline underline-offset-4">
                  Sign in
                </Link>
              </>
            )}
          </p>
        </form>
      )}
    </div>
  );
}
