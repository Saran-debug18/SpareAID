import { ArrowUpRight } from "lucide-react";

type ActionLinkProps = {
  href: string;
  children: React.ReactNode;
  variant?: "solid" | "outline";
  tone?: "dark" | "light";
  className?: string;
};

export function ActionLink({
  href,
  children,
  variant = "solid",
  tone = "dark",
  className = "",
}: ActionLinkProps) {
  const base =
    "group inline-flex items-center justify-between gap-6 border px-5 py-4 font-mono text-[11px] uppercase tracking-label transition-colors duration-300";

  const styles =
    variant === "solid"
      ? "border-safety bg-safety text-charcoal hover:border-ivory hover:bg-ivory hover:text-charcoal"
      : tone === "dark"
        ? "border-white/25 text-ivory hover:border-safety hover:text-safety"
        : "border-charcoal/30 text-charcoal hover:border-charcoal hover:bg-charcoal hover:text-ivory";

  return (
    <a href={href} className={`${base} ${styles} ${className}`}>
      <span>{children}</span>
      <ArrowUpRight
        aria-hidden="true"
        className="h-4 w-4 shrink-0 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
        strokeWidth={1.75}
      />
    </a>
  );
}
