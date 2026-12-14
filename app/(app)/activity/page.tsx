import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { DemoNote } from "@/components/app/empty-state";
import { ActivityLog } from "@/components/activity/activity-log";

export const metadata: Metadata = {
  title: "Activity log",
};

export default function ActivityPage() {
  return (
    <div>
      <PageHead
        eyebrow="Records / Demo environment"
        title="ACTIVITY LOG"
        description="A chronological record of requests, holder answers, mismatches and reservations. Times are local demo times."
        meta={[
          { label: "Events shown", value: "07" },
          { label: "Verification events", value: "05" },
          { label: "Reservations", value: "01" },
          { label: "Window", value: "11–13 Dec 2026" },
        ]}
      />

      <ActivityLog />

      <DemoNote className="mt-5">
        Demo activity record. Events are illustrative. Nothing is written to a log store
        in this build.
      </DemoNote>
    </div>
  );
}
