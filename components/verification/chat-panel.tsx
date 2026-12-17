import { Check, MessageSquare, Radio, Send, Shield } from "lucide-react";

export type VerificationMessage = {
  id?: string;
  from: "request" | "holder" | "system";
  senderLabel?: string;
  senderRole?: string;
  channel?: "IN_APP" | "TELEGRAM" | "SYSTEM";
  deliveryStatus?: string | null;
  externalRef?: string | null;
  at: string;
  text: string;
  fields?: { label: string; value: string }[];
};

function deliveryBadgeText(status: string | null | undefined): string {
  switch (status) {
    case "DELIVERED":
      return "Delivered";
    case "SENT":
    case "PENDING_TELEGRAM":
      return "Sent";
    case "FAILED":
      return "Failed";
    case "IN_APP_ONLY":
      return "In-app only";
    case "RECORDED":
      return "Recorded";
    case "EXPIRED":
      return "Expired";
    default:
      return status ?? "Recorded";
  }
}

function channelBadge(channel: VerificationMessage["channel"]) {
  if (channel === "TELEGRAM") {
    return (
      <span className="inline-flex items-center gap-1 border border-charcoal/25 bg-charcoal/10 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal">
        <Radio aria-hidden="true" className="h-2.5 w-2.5 text-safety-ink" />
        Telegram
      </span>
    );
  }
  if (channel === "SYSTEM") {
    return (
      <span className="inline-flex items-center gap-1 border border-charcoal/15 bg-ivory px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal/55">
        <Shield aria-hidden="true" className="h-2.5 w-2.5" />
        System
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 border border-charcoal/20 bg-white px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-label text-charcoal/65">
      <MessageSquare aria-hidden="true" className="h-2.5 w-2.5" />
      In-app
    </span>
  );
}

function Bubble({ message }: { message: VerificationMessage }) {
  if (message.from === "system") {
    return (
      <li className="mx-auto max-w-[92%] border border-charcoal/10 bg-ivory px-3 py-2 text-center">
        <div className="mb-1 flex items-center justify-center gap-2">
          {channelBadge(message.channel ?? "SYSTEM")}
          {message.deliveryStatus ? (
            <span className="font-mono text-[8px] uppercase tracking-label text-charcoal/40">
              {deliveryBadgeText(message.deliveryStatus)}
            </span>
          ) : null}
        </div>
        <p className="font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/60">
          {message.text}
        </p>
        <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          {message.at}
        </p>
      </li>
    );
  }

  const fromHolder = message.from === "holder";

  return (
    <li
      className={`max-w-[94%] border sm:max-w-[86%] ${
        fromHolder
          ? "mr-auto border-charcoal/20 bg-white"
          : "ml-auto border-charcoal/25 bg-charcoal text-ivory"
      }`}
    >
      <div className="px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={`font-mono text-[8px] uppercase tracking-label ${
                fromHolder ? "text-charcoal/55" : "text-steel"
              }`}
            >
              {message.senderLabel ?? (fromHolder ? "Holder" : "SpareAid check")}
              {message.senderRole ? ` · ${message.senderRole}` : ""}
            </p>
            {channelBadge(message.channel ?? "IN_APP")}
          </div>
          <span
            className={`font-mono text-[8px] uppercase tracking-label ${
              fromHolder ? "text-charcoal/40" : "text-steel/70"
            }`}
          >
            {message.at}
          </span>
        </div>

        <p
          className={`mt-1.5 text-[12px] leading-relaxed ${
            fromHolder ? "text-charcoal" : "text-ivory"
          }`}
        >
          {message.text}
        </p>

        {message.fields ? (
          <dl
            className={`mt-2 divide-y border-t ${
              fromHolder
                ? "divide-charcoal/10 border-charcoal/15"
                : "divide-white/10 border-white/15"
            }`}
          >
            {message.fields.map((field) => (
              <div
                key={field.label}
                className="flex items-baseline justify-between gap-4 py-1.5"
              >
                <dt
                  className={`font-mono text-[8px] uppercase tracking-label ${
                    fromHolder ? "text-charcoal/45" : "text-steel"
                  }`}
                >
                  {field.label}
                </dt>
                <dd
                  className={`whitespace-nowrap font-mono text-[10px] uppercase tracking-label ${
                    fromHolder ? "text-charcoal" : "text-ivory"
                  }`}
                >
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p
            className={`flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label ${
              message.deliveryStatus === "FAILED"
                ? "text-safety-ink"
                : fromHolder
                  ? "text-charcoal/40"
                  : "text-steel"
            }`}
          >
            {fromHolder ? (
              <>
                <Check aria-hidden="true" className="h-2.5 w-2.5" />
                {deliveryBadgeText(message.deliveryStatus)}
              </>
            ) : (
              <>
                {deliveryBadgeText(message.deliveryStatus)}{" "}
                <Send aria-hidden="true" className="h-2.5 w-2.5" />
              </>
            )}
          </p>
          {message.externalRef ? (
            <span
              className={`font-mono text-[8px] uppercase tracking-label ${
                fromHolder ? "text-charcoal/35" : "text-steel/65"
              }`}
            >
              {message.externalRef}
            </span>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function ChatPanel({
  messages,
  title,
  deliveryLabel,
}: {
  messages: VerificationMessage[];
  title: string;
  deliveryLabel: string;
}) {
  return (
    <div className="border border-charcoal/20 bg-ivory">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/15 bg-white px-3 py-2.5 sm:px-4">
        <p className="font-mono text-[9px] uppercase tracking-label text-charcoal">
          {title}
        </p>
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/45">
          {deliveryLabel}
        </p>
      </div>
      <ol className="space-y-2.5 px-3 py-4 sm:px-4">
        {messages.map((message, index) => (
          <Bubble key={message.id ?? `${message.at}-${index}`} message={message} />
        ))}
      </ol>
      <p className="border-t border-charcoal/15 px-3 py-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40 sm:px-4">
        Shared verification timeline (In-app + Telegram + System). Plain notes never
        change inventory quantities.
      </p>
    </div>
  );
}
