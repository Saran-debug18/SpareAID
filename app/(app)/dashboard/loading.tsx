export default function DashboardLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading operations overview</p>

      <div className="border-b border-charcoal/20 pb-6">
        <div className="h-2.5 w-40 animate-pulse bg-charcoal/10" />
        <div className="mt-5 h-12 w-[min(100%,520px)] animate-pulse bg-charcoal/10" />
        <div className="mt-4 h-3 w-[min(100%,380px)] animate-pulse bg-charcoal/10" />
      </div>

      <div className="grid grid-cols-2 gap-px border border-charcoal/15 bg-charcoal/15 lg:grid-cols-4">
        {[0, 1, 2, 3].map((cell) => (
          <div key={cell} className="bg-white p-5">
            <div className="h-2.5 w-24 animate-pulse bg-charcoal/10" />
            <div className="mt-5 h-10 w-14 animate-pulse bg-charcoal/10" />
            <div className="mt-4 h-2.5 w-32 animate-pulse bg-charcoal/10" />
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-12">
        <div className="border border-charcoal/15 bg-white lg:col-span-8">
          <div className="border-b border-charcoal/15 px-5 py-4">
            <div className="h-2.5 w-40 animate-pulse bg-charcoal/10" />
          </div>
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              className="flex items-center gap-4 border-b border-charcoal/10 px-5 py-4"
            >
              <div className="h-2.5 w-16 animate-pulse bg-charcoal/10" />
              <div className="h-4 w-28 animate-pulse bg-charcoal/10" />
              <div className="ml-auto h-2.5 w-20 animate-pulse bg-charcoal/10" />
            </div>
          ))}
        </div>
        <div className="border border-charcoal/15 bg-white lg:col-span-4">
          <div className="border-b border-charcoal/15 px-5 py-4">
            <div className="h-2.5 w-44 animate-pulse bg-charcoal/10" />
          </div>
          {[0, 1, 2].map((row) => (
            <div key={row} className="border-b border-charcoal/10 px-5 py-4">
              <div className="h-3 w-full animate-pulse bg-charcoal/10" />
              <div className="mt-2 h-2.5 w-2/3 animate-pulse bg-charcoal/10" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
