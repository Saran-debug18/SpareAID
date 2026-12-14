import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { RequestForm } from "@/components/requests/request-form";

export const metadata: Metadata = {
  title: "Find a spare",
};

export default function NewRequestPage() {
  return (
    <div>
      <PageHead
        eyebrow="New request / Demo environment"
        title="FIND THE MISSING PART."
        description="Give the part designation, or the clearest description you have. SpareAid checks the engineering rules before it asks a holder."
        actions={
          <Link href="/requests" className={btn.outline}>
            My requests
          </Link>
        }
        meta={[
          { label: "Request prefix", value: "SR-24xx" },
          { label: "Rule set", value: "R-04 · 4 checks" },
          { label: "Live channel", value: "None connected" },
        ]}
      />

      <RequestForm />
    </div>
  );
}
