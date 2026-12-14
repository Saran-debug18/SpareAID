import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import { RequestsBrowser } from "@/components/requests/requests-browser";

export const metadata: Metadata = {
  title: "My requests",
};

export default function RequestsPage() {
  return (
    <div>
      <PageHead
        eyebrow="Workspace / Demo environment"
        title="MY REQUESTS"
        description="Every missing-part request, its match tier and the state of its physical checks."
        actions={
          <Link href="/requests/new" className={btn.solid}>
            <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
            Find a spare
          </Link>
        }
        meta={[
          { label: "Total requests", value: "06" },
          { label: "Line stopped", value: "02" },
          { label: "Awaiting holder", value: "03" },
          { label: "Reserved", value: "01" },
        ]}
      />

      <RequestsBrowser />

      <DemoNote className="mt-4">
        Demo register. Requests, holder counts and timestamps are illustrative and are
        not connected to a database.
      </DemoNote>
    </div>
  );
}
