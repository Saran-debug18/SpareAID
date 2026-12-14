export function EmptyState({
  title,
  copy,
  action,
}: {
  title: string;
  copy: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border border-dashed border-charcoal/25 bg-charcoal/[0.02] px-5 py-10 text-center">
      <p className="font-display text-xl uppercase tracking-wide">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-charcoal/60">
        {copy}
      </p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function DemoNote({
  children,
  tone = "neutral",
  className = "",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "accent";
  className?: string;
}) {
  return (
    <p
      className={`flex gap-2.5 border px-3 py-2.5 font-mono text-[9px] uppercase leading-relaxed tracking-label ${
        tone === "accent"
          ? "border-safety-ink/40 bg-safety/[0.06] text-charcoal/70"
          : "border-charcoal/15 bg-charcoal/[0.02] text-charcoal/55"
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`mt-[3px] h-1.5 w-1.5 shrink-0 ${tone === "accent" ? "bg-safety" : "bg-charcoal/30"}`}
      />
      <span>{children}</span>
    </p>
  );
}
