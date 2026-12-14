import { Check, Send } from "lucide-react";
import type { VerificationMessage } from "@/lib/spareaid-data";

function Bubble({ message }: { message: VerificationMessage }) {
  if (message.from === "system") {
    return (
      <li className="mx-auto max-w-[92%] border border-charcoal/10 bg-ivory px-3 py-2 text-center">
        <p className="font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/45">
          {message.text}
        </p>
        <p className="mt-1 font-mono text-[8px] uppercase tracking-label text-charcoal/30">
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
          : message.from === "engineer"
            ? "ml-auto border-safety-ink/45 bg-safety/[0.07]"
            : "ml-auto border-charcoal/25 bg-charcoal text-ivory"
      }`}
    >
      <div className="px-3 py-2.5 sm:px-4">
        <div className="flex items-baseline justify-between gap-3">
          <p
            className={`font-mono text-[8px] uppercase tracking-label ${
              message.from === "request" ? "text-steel" : "text-charcoal/45"
            }`}
          >
            {message.from === "holder"
              ? "Holder"
              : message.from === "engineer"
                ? "Engineer / demo action"
                : "SpareAid check request"}
          </p>
          <span
            className={`font-mono text-[8px] uppercase tracking-label ${
              message.from === "request" ? "text-steel/70" : "text-charcoal/35"
            }`}
          >
            {message.at}
          </span>
        </div>

        <p
          className={`mt-1.5 text-[12px] leading-relaxed ${
            message.from === "request" ? "text-ivory" : "text-charcoal"
          }`}
        >
          {message.text}
        </p>

        {message.fields ? (
          <dl
            className={`mt-2 divide-y border-t ${
              message.from === "request"
                ? "divide-white/10 border-white/15"
                : "divide-charcoal/10 border-charcoal/15"
            }`}
          >
            {message.fields.map((field) => (
              <div
                key={field.label}
                className="flex items-baseline justify-between gap-4 py-1.5"
              >
                <dt
                  className={`font-mono text-[8px] uppercase tracking-label ${
                    message.from === "request" ? "text-steel" : "text-charcoal/45"
                  }`}
                >
                  {field.label}
                </dt>
                <dd
                  className={`whitespace-nowrap font-mono text-[10px] uppercase tracking-label ${
                    message.from === "request" ? "text-ivory" : "text-charcoal"
                  }`}
                >
                  {field.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}

        {fromHolder ? (
          <p className="mt-2 flex items-center gap-1.5 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
            <Check aria-hidden="true" className="h-2.5 w-2.5" />
            Answer logged
          </p>
        ) : null}
        {message.from === "request" ? (
          <p className="mt-2 flex items-center justify-end gap-1.5 font-mono text-[8px] uppercase tracking-label text-steel">
            Sent <Send aria-hidden="true" className="h-2.5 w-2.5" />
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function ChatPanel({
  messages,
  title,
}: {
  messages: VerificationMessage[];
  title: string;
}) {
  return (
    <div className="border border-charcoal/20 bg-ivory">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/15 bg-white px-3 py-2.5 sm:px-4">
        <p className="font-mono text-[9px] uppercase tracking-label text-charcoal">
          {title}
        </p>
        <p className="font-mono text-[8px] uppercase tracking-label text-charcoal/35">
          Demo transcript · no channel connected
        </p>
      </div>
      <ol className="space-y-2.5 px-3 py-4 sm:px-4">
        {messages.map((message, index) => (
          <Bubble key={`${message.at}-${index}`} message={message} />
        ))}
      </ol>
      <p className="border-t border-charcoal/15 px-3 py-2 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/35 sm:px-4">
        Telegram-style illustration. No message was sent or received.
      </p>
    </div>
  );
}
