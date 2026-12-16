import { Radio, WifiOff } from "lucide-react";

export function ResponseSourceBadge({
  source,
  className = "",
}: {
  source: string | null;
  className?: string;
}) {
  if (source === "telegram") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 border border-charcoal bg-charcoal px-2 py-1 font-mono text-[8px] uppercase tracking-label text-ivory ${className}`}
      >
        <Radio aria-hidden="true" className="h-2.5 w-2.5 text-safety" strokeWidth={2} />
        Telegram response
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 border border-dashed border-charcoal/35 bg-white px-2 py-1 font-mono text-[8px] uppercase tracking-label text-charcoal/60 ${className}`}
    >
      <WifiOff aria-hidden="true" className="h-2.5 w-2.5" strokeWidth={2} />
      {source ? source : "No response recorded"}
    </span>
  );
}
