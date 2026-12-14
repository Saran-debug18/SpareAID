import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import { ResponseSourceBadge } from "@/components/verification/response-source-badge";
import { VerificationConsole } from "@/components/verification/verification-console";
import { demoVerifications } from "@/lib/spareaid-data";

export const metadata: Metadata = {
  title: "Verification",
};

export default function VerificationPage() {
  return (
    <div>
      <PageHead
        eyebrow="Physical checks / Demo environment"
        title="VERIFICATION QUEUE"
        description="A holder answer is a time-stamped physical check, not a stock record. Read the marking, the quantity and the condition on every reply."
        actions={
          <Link href="/requests/SR-2418/matches" className={btn.outline}>
            Open match set
          </Link>
        }
        meta={[
          { label: "Pending", value: "01" },
          { label: "Confirmed", value: "01" },
          { label: "Needs action", value: "02" },
          { label: "Median answer", value: "11 min" },
        ]}
      />

      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <div className="flex flex-wrap items-start gap-2.5 border border-charcoal/20 bg-white px-3 py-2.5">
          <ResponseSourceBadge source="telegram" />
          <p className="min-w-[12rem] flex-1 text-[11px] leading-relaxed text-charcoal/55">
            Not connected in this build. A real holder answer would carry this label.
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2.5 border border-charcoal/20 bg-white px-3 py-2.5">
          <ResponseSourceBadge source="demo" />
          <p className="min-w-[12rem] flex-1 text-[11px] leading-relaxed text-charcoal/55">
            Every record below uses this label. Answers are written demo data.
          </p>
        </div>
      </div>

      <DemoNote className="mb-4" tone="accent">
        DEMO — No Telegram bot, message queue or webhook exists. The transcripts
        illustrate the intended holder workflow only.
      </DemoNote>

      <VerificationConsole records={demoVerifications} />

      <p className="mt-4 border-t border-charcoal/15 pt-3 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
        Rules — a confirmation must state the designation, the quantity, the condition
        and a timestamp. A mismatch removes the candidate from the ranked list.
      </p>
    </div>
  );
}
