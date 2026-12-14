export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <svg
        viewBox="0 0 32 32"
        aria-hidden="true"
        className="h-6 w-6 text-ivory"
        fill="none"
      >
        <path
          d="M16 2.4 27.6 9.2v13.6L16 29.6 4.4 22.8V9.2Z"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path d="M12.4 12.4h7.2v7.2h-7.2z" fill="#F26A21" />
      </svg>
      <span className="font-display text-lg uppercase tracking-[0.14em] text-ivory">
        SpareAid
      </span>
    </span>
  );
}
