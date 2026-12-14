import { Check, CircleHelp, Minus, X } from "lucide-react";
import type {
  AttributeProvenance,
  ProvenanceState,
} from "@/src/lib/matching-service/dto";
import type { AttributeComparison, ComparisonResult } from "@/src/lib/matching/types";

const resultStyles: Record<
  ComparisonResult,
  { label: string; className: string; icon: typeof Check }
> = {
  equal: { label: "Match", className: "text-charcoal/45", icon: Check },
  differs: { label: "Differs", className: "text-safety-ink", icon: Minus },
  unknown: { label: "Not stated", className: "text-charcoal/60", icon: CircleHelp },
  not_applicable: { label: "Not applicable", className: "text-charcoal/40", icon: Minus },
};

const provenanceLabel: Record<ProvenanceState, string> = {
  stated: "written",
  convention: "by convention",
  derived: "derived",
  "not stated": "not stated",
  "not applicable": "n/a",
};

export function AttributeTable({
  comparisons,
  provenance,
  caption,
  emptyLabel = "No comparison rows.",
}: {
  comparisons: AttributeComparison[];
  provenance?: AttributeProvenance[];
  caption: string;
  emptyLabel?: string;
}) {
  if (comparisons.length === 0) {
    return (
      <p className="mt-2 border border-dashed border-charcoal/20 px-3 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-label text-charcoal/45">
        {emptyLabel}
      </p>
    );
  }

  const provenanceByLabel = new Map(
    (provenance ?? []).map((entry) => [entry.label, entry]),
  );

  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-y border-charcoal/15">
            <th
              scope="col"
              className="py-1.5 pr-2 font-mono text-[8px] font-normal uppercase tracking-label text-charcoal/40"
            >
              Attribute
            </th>
            <th
              scope="col"
              className="hidden px-2 py-1.5 font-mono text-[8px] font-normal uppercase tracking-label text-charcoal/40 sm:table-cell"
            >
              Requested
            </th>
            <th
              scope="col"
              className="px-2 py-1.5 font-mono text-[8px] font-normal uppercase tracking-label text-charcoal/40"
            >
              Candidate
            </th>
            <th
              scope="col"
              className="hidden px-2 py-1.5 font-mono text-[8px] font-normal uppercase tracking-label text-charcoal/40 md:table-cell"
            >
              Source
            </th>
            <th
              scope="col"
              className="py-1.5 pl-2 text-right font-mono text-[8px] font-normal uppercase tracking-label text-charcoal/40"
            >
              Rule
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-charcoal/10">
          {comparisons.map((row) => {
            const style = resultStyles[row.result];
            const Icon = style.icon;
            const source = provenanceByLabel.get(row.label);
            return (
              <tr key={row.attribute}>
                <th
                  scope="row"
                  className="py-2 pr-2 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/55"
                >
                  {row.label}
                </th>
                <td className="hidden px-2 py-2 text-[11px] tabular-nums text-charcoal/50 sm:table-cell">
                  {row.requested}
                </td>
                <td className="px-2 py-2 text-[11px] tabular-nums text-charcoal">
                  <span className="mr-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40 sm:hidden">
                    {row.requested} →
                  </span>
                  {row.candidate}
                </td>
                <td className="hidden px-2 py-2 font-mono text-[8px] uppercase tracking-label text-charcoal/45 md:table-cell">
                  {source ? provenanceLabel[source.state] : "—"}
                </td>
                <td className="py-2 pl-2 text-right">
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-[8px] uppercase tracking-label ${style.className}`}
                  >
                    <Icon aria-hidden="true" className="h-2.5 w-2.5" strokeWidth={2} />
                    {style.label}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
