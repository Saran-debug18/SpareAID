export function Panel({
  title,
  meta,
  action,
  children,
  className = "",
  bodyClassName = "p-4 sm:p-5",
}: {
  title: string;
  meta?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`flex flex-col border border-charcoal/15 bg-white ${className}`}>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-charcoal/15 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-mono text-[10px] uppercase leading-tight tracking-label text-charcoal">
            {title}
          </h2>
          {meta ? (
            <p className="mt-1.5 font-mono text-[9px] uppercase leading-tight tracking-label text-charcoal/45">
              {meta}
            </p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>
      <div className={`flex-1 ${bodyClassName}`}>{children}</div>
    </section>
  );
}
