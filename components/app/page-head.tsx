export function PageHead({
  eyebrow,
  title,
  description,
  actions,
  meta,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  meta?: { label: string; value: string }[];
}) {
  return (
    <div className="mb-6 border-b border-charcoal/20 pb-6">
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-6">
        <div className="min-w-0">
          <p className="label text-charcoal/50">{eyebrow}</p>
          <h1 className="display mt-3 text-[9vw] leading-[0.9] sm:text-5xl xl:text-6xl">
            {title}
          </h1>
          {description ? (
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-charcoal/65">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2.5">{actions}</div>
        ) : null}
      </div>

      {meta && meta.length > 0 ? (
        <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-3 border-t border-charcoal/15 pt-4">
          {meta.map((item) => (
            <div key={item.label}>
              <dt className="font-mono text-[9px] uppercase tracking-label text-charcoal/45">
                {item.label}
              </dt>
              <dd className="mt-1 text-[13px]">{item.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
