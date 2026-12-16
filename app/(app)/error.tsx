"use client";

import { AlertTriangle } from "lucide-react";
import { btn } from "@/components/app/button-styles";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-xl border border-charcoal/20 bg-white p-6 sm:p-8">
      <AlertTriangle aria-hidden="true" className="h-5 w-5 text-safety-ink" strokeWidth={1.75} />
      <p className="mt-4 font-mono text-[9px] uppercase tracking-label text-safety-ink">
        Console error
      </p>
      <h1 className="mt-2 font-display text-3xl uppercase leading-none tracking-wide">
        This screen could not load
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-charcoal/60">
        The console hit an unexpected error while loading. No demo data is shown as a
        fallback and nothing was changed. Try again, or sign in again if your session
        ended.
      </p>
      {error.digest ? (
        <p className="mt-3 font-mono text-[9px] uppercase tracking-label text-charcoal/35">
          Reference {error.digest}
        </p>
      ) : null}
      <button type="button" onClick={reset} className={`${btn.solid} mt-6`}>
        Try again
      </button>
    </div>
  );
}
