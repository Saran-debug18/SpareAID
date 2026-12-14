export type PillTone =
  | "positive"
  | "pending"
  | "negative"
  | "neutral"
  | "muted"
  | "solid";

const tones: Record<PillTone, string> = {
  positive: "border-safety-ink/45 bg-safety/10 text-safety-ink",
  pending: "border-dashed border-charcoal/40 bg-transparent text-charcoal/70",
  negative: "border-charcoal bg-charcoal text-ivory",
  neutral: "border-charcoal/25 bg-white text-charcoal/70",
  muted: "border-charcoal/15 bg-charcoal/[0.04] text-charcoal/45",
  solid: "border-safety bg-safety text-charcoal",
};

export function StatusPill({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: PillTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 border px-2 py-1 font-mono text-[9px] uppercase leading-none tracking-label ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
