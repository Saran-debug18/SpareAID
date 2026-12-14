import { CircleSlash } from "lucide-react";
import { Panel } from "@/components/app/panel";
import { AttributeTable } from "@/components/matching/attribute-table";
import type { CandidateDto } from "@/src/lib/matching-service/dto";

/**
 * Rejected candidates.
 *
 * Shown separately and never presented as a match: the request is not ranked,
 * not offered and not counted with the results.
 */
export function RejectedCandidates({ candidates }: { candidates: CandidateDto[] }) {
  if (candidates.length === 0) return null;

  return (
    <Panel
      title="Rejected by rules"
      meta="Never ranked · shown so the decision is visible"
      bodyClassName="p-0"
    >
      <ul className="divide-y divide-charcoal/10">
        {candidates.map((candidate) => (
          <li key={candidate.inventoryItemId} className="px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CircleSlash
                  aria-hidden="true"
                  className="mt-1 h-3.5 w-3.5 shrink-0 text-charcoal/40"
                  strokeWidth={1.75}
                />
                <div>
                  <p className="font-display text-xl uppercase leading-none tracking-wide line-through decoration-charcoal/30">
                    {candidate.designation}
                  </p>
                  <p className="mt-1 text-[11px] text-charcoal/50">
                    {candidate.holder.code} · {candidate.holder.name} ·{" "}
                    {candidate.availability.availableQuantity} pcs available
                    {candidate.freshness.stale ? " · needs check" : ""}
                  </p>
                </div>
              </div>
              <span className="border border-charcoal bg-charcoal px-2 py-1 font-mono text-[8px] uppercase tracking-label text-ivory">
                {candidate.reason.code.replaceAll("_", " ")}
              </span>
            </div>

            <p className="mt-3 border-l-2 border-safety pl-2.5 text-[12px] leading-relaxed text-charcoal/70">
              {candidate.reason.message}
            </p>

            <AttributeTable
              comparisons={candidate.comparisons}
              provenance={candidate.provenance}
              caption={`Rejected candidate ${candidate.designation}: attributes against the request.`}
              emptyLabel="The designation could not be parsed, so no comparison rows exist."
            />

            <p className="mt-2 font-mono text-[8px] uppercase tracking-label text-charcoal/35">
              Record {candidate.inventoryItemId.slice(0, 12)} · rejection reason code:{" "}
              {candidate.reason.code}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
