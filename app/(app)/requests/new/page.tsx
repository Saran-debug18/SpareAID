import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { RequestForm } from "@/components/requests/request-form";

export const metadata: Metadata = { title: "Find a spare" };

export default function NewRequestPage() {
  return (
    <div>
      <PageHead
        eyebrow="New request / Live database"
        title="FIND THE MISSING PART."
        description="Give the part designation and, if the datasheet states them, the boundary dimensions. Missing dimensions are stored as not stated and can lead to T4. The request is saved first, then matched by the real MA-1.2 API."
        actions={
          <Link href="/requests" className={btn.outline}>My requests</Link>
        }
        meta={[
          { label: "Rule set", value: "MA-1.2" },
          { label: "Storage", value: "PostgreSQL" },
          { label: "Live channel", value: "None connected" },
        ]}
      />
      <RequestForm />
    </div>
  );
}
