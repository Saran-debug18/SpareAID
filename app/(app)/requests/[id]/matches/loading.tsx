export default function MatchesLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading match results</p>

      <div className="border-b border-charcoal/20 pb-6">
        <div className="h-2.5 w-44 animate-pulse bg-charcoal/10" />
        <div className="mt-5 h-12 w-[min(100%,560px)] animate-pulse bg-charcoal/10" />
        <div className="mt-4 h-3 w-[min(100%,420px)] animate-pulse bg-charcoal/10" />
      </div>

      <div className="grid grid-cols-2 gap-px border border-charcoal/15 bg-charcoal/15 sm:grid-cols-4">
        {[0, 1, 2, 3].map((cell) => (
          <div key={cell} className="bg-white px-4 py-3.5">
            <div className="h-2.5 w-16 animate-pulse bg-charcoal/10" />
            <div className="mt-2 h-5 w-24 animate-pulse bg-charcoal/10" />
          </div>
        ))}
      </div>

      <div className="mt-6 border border-charcoal/15 bg-white px-4 py-3">
        <div className="h-2.5 w-64 animate-pulse bg-charcoal/10" />
      </div>

      {[0, 1].map((block) => (
        <div key={block} className="mt-8">
          <div className="h-3 w-52 animate-pulse bg-charcoal/10" />
          <div className="mt-4 border border-charcoal/15 bg-white">
            <div className="border-b border-charcoal/10 px-5 py-4">
              <div className="h-6 w-40 animate-pulse bg-charcoal/10" />
            </div>
            <div className="grid gap-3 px-5 py-4 sm:grid-cols-2">
              <div className="space-y-2">
                {[0, 1, 2].map((row) => (
                  <div key={row} className="h-2.5 w-full animate-pulse bg-charcoal/10" />
                ))}
              </div>
              <div className="space-y-2">
                {[0, 1, 2].map((row) => (
                  <div key={row} className="h-2.5 w-4/5 animate-pulse bg-charcoal/10" />
                ))}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
