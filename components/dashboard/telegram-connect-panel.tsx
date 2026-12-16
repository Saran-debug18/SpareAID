"use client";

import { useCallback, useEffect, useState } from "react";
import { Link2, RefreshCw, Send } from "lucide-react";
import { btn } from "@/components/app/button-styles";
import { Panel } from "@/components/app/panel";
import { StatusPill } from "@/components/app/status-pill";

type VerificationDto = {
  id: string;
  reference: string;
  status: string;
  requestedQuantity: number;
  confirmedQuantity: number | null;
  confirmedCondition: string | null;
  confirmedDesignation: string | null;
  responseNote: string | null;
  requestedAt: string;
  respondedAt: string | null;
  expiresAt: string;
  expired: boolean;
  deliveryStatus: string;
  deliveryAttempts: number;
  deliverySentAt: string | null;
  request: {
    id: string;
    reference: string;
    designation: string;
    manufacturer: string | null;
    quantity: number;
  };
  inventoryItem: {
    id: string;
    designation: string;
    manufacturer: string | null;
    condition: string;
    recordedQuantity: number;
    confirmedQuantity: number;
    reservedQuantity: number;
  } | null;
  response: {
    outcome: string;
    confirmedQuantity: number | null;
    confirmedCondition: string | null;
    note: string | null;
    respondedAt: string;
  } | null;
};

type ConnectionDto = {
  connected: boolean;
  botUsername: string | null;
  telegram: {
    username: string | null;
    displayName: string | null;
    linkedAt: string;
  } | null;
  linkTtlMinutes: number;
  verificationTtlMinutes: number;
  verificationRequests: VerificationDto[];
};

type LinkCodeDto = {
  token: string;
  deepLink: string | null;
  botUsername: string | null;
  manualCommand: string;
  expiresAt: string;
  linkTtlMinutes: number;
  connected: boolean;
};

function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString();
}

function conditionLabel(value: string | null): string {
  if (!value) return "";
  return value.charAt(0) + value.slice(1).toLowerCase().replace("_", " ");
}

function statusTone(status: string): "positive" | "pending" | "negative" | "muted" | "neutral" {
  switch (status) {
    case "CONFIRMED":
    case "PARTIALLY_AVAILABLE":
      return "positive";
    case "PENDING":
      return "pending";
    case "UNAVAILABLE":
    case "NEEDS_CLARIFICATION":
      return "negative";
    case "TIMED_OUT":
    case "CANCELLED":
      return "muted";
    default:
      return "neutral";
  }
}

function statusLabel(status: string): string {
  return status
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function deliveryLabel(status: string): string {
  switch (status) {
    case "SENT":
      return "Telegram sent";
    case "FAILED":
      return "Telegram not delivered";
    default:
      return "Telegram not sent";
  }
}

function responseSummary(row: VerificationDto): string {
  if (row.response) {
    const parts = [
      statusLabel(row.response.outcome),
      row.response.confirmedQuantity !== null
        ? `${row.response.confirmedQuantity} pcs`
        : null,
      row.response.confirmedCondition
        ? conditionLabel(row.response.confirmedCondition)
        : null,
      row.response.note ? `"${row.response.note}"` : null,
    ].filter(Boolean);
    return parts.join(" · ");
  }
  if (row.status === "PENDING") {
    return row.deliveryStatus === "FAILED"
      ? "Check not delivered. Ask the engineer to retry."
      : "Waiting for the holder answer.";
  }
  if (row.status === "TIMED_OUT") {
    return "Expired before an answer.";
  }
  return statusLabel(row.status);
}

export function TelegramConnectPanel() {
  const [data, setData] = useState<ConnectionDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkCode, setLinkCode] = useState<LinkCodeDto | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/telegram/link", {
        cache: "no-store",
        headers: { accept: "application/json" },
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setError(body?.error?.message ?? "Telegram connection state could not be loaded.");
        return;
      }
      setData(body.data as ConnectionDto);
    } catch {
      setError("The API could not be reached. Telegram state is unchanged.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refresh();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function generateLink() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/telegram/link", {
        method: "POST",
        headers: { accept: "application/json" },
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.data === null) {
        setError(body?.error?.message ?? "The link code could not be generated.");
        return;
      }
      setLinkCode(body.data as LinkCodeDto);
      await refresh();
    } catch {
      setError("The API could not be reached. No link code was generated.");
    } finally {
      setBusy(false);
    }
  }

  const connected = data?.connected ?? false;

  return (
    <Panel
      title="Telegram stock checks"
      meta="Holder connection"
      action={
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="font-mono text-[9px] uppercase tracking-label text-charcoal/55 transition-colors hover:text-charcoal disabled:text-charcoal/30"
        >
          <RefreshCw aria-hidden="true" className="mr-1 inline h-3 w-3" />
          Refresh
        </button>
      }
    >
      {error ? (
        <p
          role="alert"
          className="mb-3 border border-safety/30 bg-safety/5 px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-label text-safety-ink"
        >
          {error}
        </p>
      ) : null}

      {loading && !data ? (
        <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
          Loading Telegram connection…
        </p>
      ) : null}

      {data ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-charcoal/15 bg-ivory/50 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <StatusPill tone={connected ? "positive" : "pending"}>
                {connected ? "Connected" : "Not connected"}
              </StatusPill>
              <p className="text-[11px] text-charcoal/65">
                {connected && data.telegram
                  ? `${data.telegram.username ? "@" + data.telegram.username : data.telegram.displayName ?? "Telegram user"} · linked ${shortDate(data.telegram.linkedAt)}`
                  : "No Telegram account is linked to this holder."}
              </p>
            </div>
            {!connected ? (
              <button
                type="button"
                disabled={busy}
                onClick={generateLink}
                className={`${btn.dark} px-3 py-2 text-[9px] disabled:cursor-not-allowed disabled:border-charcoal/20 disabled:bg-charcoal/10 disabled:text-charcoal/35`}
              >
                <Link2 aria-hidden="true" className="h-3 w-3" />
                {busy ? "Generating link code" : "Generate link code"}
              </button>
            ) : null}
          </div>

          {!connected && !linkCode ? (
            <ol className="space-y-1.5 border border-dashed border-charcoal/20 px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/55">
              <li>1. Generate a single-use link code.</li>
              <li>2. Open the Telegram bot and send /start with that code.</li>
              <li>3. The code expires after {data.linkTtlMinutes} minutes.</li>
              <li>4. Only one Telegram account may be linked to one holder.</li>
            </ol>
          ) : null}

          {linkCode ? (
            <div className="space-y-2 border border-charcoal/15 bg-white px-3 py-2.5">
              <p className="font-mono text-[9px] uppercase tracking-label text-charcoal/55">
                Single-use code · expires {shortDate(linkCode.expiresAt)}
              </p>
              {linkCode.deepLink ? (
                <a
                  href={linkCode.deepLink}
                  target="_blank"
                  rel="noreferrer"
                  className={`${btn.solid} w-full text-[9px]`}
                >
                  <Send aria-hidden="true" className="h-3 w-3" />
                  Open Telegram bot
                </a>
              ) : (
                <p className="font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/55">
                  Set TELEGRAM_BOT_USERNAME on the server to create a direct bot link. Open your bot manually and send the command below.
                </p>
              )}
              <code className="block border border-charcoal/15 bg-ivory px-2 py-1.5 font-mono text-[10px] tracking-label text-charcoal">
                {linkCode.manualCommand}
              </code>
              <p className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
                Do not share this code. It can link only this holder account.
              </p>
            </div>
          ) : null}

          {connected ? (
            <p className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
              Physical stock checks arrive in this chat. A holder answer updates
              stock and audit records only. It is not a reservation or a
              compatibility decision.
            </p>
          ) : null}

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="font-mono text-[9px] uppercase tracking-label text-charcoal">
                Verification requests
              </h3>
              <span className="font-mono text-[9px] uppercase tracking-label text-charcoal/40">
                {data.verificationRequests.length}
              </span>
            </div>
            {data.verificationRequests.length === 0 ? (
              <p className="border border-dashed border-charcoal/20 px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
                No physical stock checks have been requested for this holder.
              </p>
            ) : (
              <ul className="divide-y divide-charcoal/10 border border-charcoal/15">
                {data.verificationRequests.map((row) => (
                  <li key={row.id} className="px-3 py-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-mono text-[10px] uppercase tracking-label text-charcoal">
                        {row.reference} · {row.request.designation}
                      </p>
                      <StatusPill tone={statusTone(row.status)}>
                        {statusLabel(row.status)}
                      </StatusPill>
                    </div>
                    <p className="mt-1 text-[11px] text-charcoal/60">
                      {row.request.manufacturer
                        ? `${row.request.manufacturer} · `
                        : ""}
                      requested {row.requestedQuantity} pcs · expires{" "}
                      {shortDate(row.expiresAt)}
                    </p>
                    <p className="mt-1 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
                      {responseSummary(row)}
                      {row.deliveryStatus !== "SENT" && row.status === "PENDING"
                        ? ` · ${deliveryLabel(row.deliveryStatus)}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </Panel>
  );
}
