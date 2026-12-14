import { Check, Minus, X } from "lucide-react";
import type { MatchAttribute } from "@/lib/spareaid-data";

const resultStyles = {
  match: { label: "Match", className: "text-charcoal/45", icon: Check },
  differs: { label: "Differs", className: "text-safety-ink", icon: Minus },
  fail: { label: "Fail", className: "text-charcoal", icon: X },
} as const;

export function AttributeTable({
  attributes,
  caption,
}: {
  attributes: MatchAttribute[];
  caption: string;
}) {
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
              className="py-1.5 pl-2 text-right font-mono text-[8px] font-normal uppercase tracking-label text-charcoal/40"
            >
              Rule
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-charcoal/10">
          {attributes.map((attribute) => {
            const style = resultStyles[attribute.result];
            const Icon = style.icon;
            return (
              <tr key={attribute.label}>
                <th
                  scope="row"
                  className="py-2 pr-2 font-mono text-[9px] font-normal uppercase tracking-label text-charcoal/55"
                >
                  {attribute.label}
                </th>
                <td className="hidden px-2 py-2 text-[11px] tabular-nums text-charcoal/50 sm:table-cell">
                  {attribute.requested}
                </td>
                <td className="px-2 py-2 text-[11px] tabular-nums text-charcoal">
                  <span className="mr-1 font-mono text-[9px] uppercase tracking-label text-charcoal/40 sm:hidden">
                    {attribute.requested} →
                  </span>
                  {attribute.candidate}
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
