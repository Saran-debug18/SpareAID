import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { AccessDenied } from "@/components/app/access-denied";
import { RequestForm } from "@/components/requests/request-form";
import { requirePageUser } from "~/lib/auth";

export const metadata: Metadata = { title: "Find a spare" };
export const dynamic = "force-dynamic";

export default async function NewRequestPage() {
  const user = await requirePageUser("/requests/new");

  if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
    return (
      <div>
        <PageHead
          eyebrow="New request / Access control"
          title="FIND THE MISSING PART."
          description="Spare requests can be created by engineer and administrator accounts only."
        />
        <AccessDenied copy="Holder accounts manage stock under Inventory. They cannot create spare requests." />
      </div>
    );
  }

  return (
    <div>
      <PageHead
        eyebrow="New request / Live database / Signed-in identity"
        title="FIND THE MISSING PART."
        description="Give the part designation and, if the datasheet states them, the boundary dimensions. Missing dimensions are stored as not stated and can lead to T4. The request is saved under your signed-in account, then matched by the real MA-1.2 API."
        actions={
          <Link href="/requests" className={btn.outline}>My requests</Link>
        }
        meta={[
          { label: "Rule set", value: "MA-1.2" },
          { label: "Requester", value: user.email },
          { label: "Live channel", value: "None connected" },
        ]}
      />
      <RequestForm accountEmail={user.email} />
    </div>
  );
}
