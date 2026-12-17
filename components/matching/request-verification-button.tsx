"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import type { CandidateVerificationDto } from "@/src/lib/matching-service/dto";

type Props = {
  requestId: string;
  inventoryItemId: string;
  verification: CandidateVerificationDto | null;
  onChanged: () => Promise<void>;
};

export function RequestVerificationButton({
  requestId,
  inventoryItemId,
  verification,
  onChanged,
}: Props) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const canRequest =
    verification === null ||
    verification.status === "TIMED_OUT" ||
    (verification.status === "PENDING" &&
      verification.deliveryStatus === "FAILED");

  if (!canRequest) {
    const label =
      verification?.status === "PENDING"
        ? verification.deliveryStatus === "SENT"
          ? "Check pending (Telegram sent)"
          : "Check pending (in-app queue)"
        : "Holder answer recorded";
    return (
      <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
        {label}
      </span>
    );
  }

  async function requestCheck() {
    setWorking(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/requests/${encodeURIComponent(requestId)}/verifications`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ inventoryItemId }),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setError(
          body?.error?.message ??
            "Verification request could not be created. No stock was changed.",
        );
        return;
      }
      const sent = Boolean(body.data.sent);
      const warning =
        typeof body.data.notificationWarning === "string"
          ? body.data.notificationWarning
          : null;
      setMessage(
        sent
          ? "Verification check created and sent via Telegram."
          : warning ??
            (body.data.reused
              ? "Active verification check reused in holder queue."
              : "Verification check created in holder's SpareAid queue."),
      );
      await onChanged();
    } catch {
      setError(
        "The API could not be reached. No check was created and no stock was changed.",
      );
    } finally {
      setWorking(false);
    }
  }

  const label =
    verification === null
      ? "Request verification"
      : verification.status === "TIMED_OUT"
        ? "New verification check"
        : "Retry Telegram notice";

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        type="button"
        disabled={working}
        onClick={requestCheck}
        className={`${btn.dark} px-3 py-2 text-[9px] disabled:cursor-not-allowed disabled:border-charcoal/20 disabled:bg-charcoal/10 disabled:text-charcoal/35`}
      >
        <Send aria-hidden="true" className="h-3 w-3" />
        {working ? "Creating check" : label}
      </button>
      {error ? (
        <p
          role="alert"
          className="max-w-xs text-right font-mono text-[8px] uppercase leading-relaxed tracking-label text-safety-ink"
        >
          {error}
        </p>
      ) : null}
      {message ? (
        <p
          role="status"
          className="max-w-xs text-right font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/50"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
