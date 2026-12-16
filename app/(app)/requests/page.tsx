import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote, EmptyState } from "@/components/app/empty-state";
import { AccessDenied } from "@/components/app/access-denied";
import { RequestsBrowser } from "@/components/requests/requests-browser";
import { requirePageUser } from "~/lib/auth";
import { fetchApi } from "~/lib/server-api";

export const metadata: Metadata = { title: "My requests" };
export const dynamic = "force-dynamic";

type RequestRow = {
  id: string;
  reference: string;
  designation: string;
  manufacturer: string | null;
  boreMm: number | null;
  outerDiameterMm: number | null;
  widthMm: number | null;
  quantity: number;
  urgency: string;
  status: string;
  machineLine: string | null;
  createdAt: string;
  updatedAt: string;
};

export default async function RequestsPage() {
  const user = await requirePageUser("/requests");

  if (user.role !== "ENGINEER" && user.role !== "ADMIN") {
    return (
      <div>
        <PageHead
          eyebrow="Workspace / Access control"
          title="MY REQUESTS"
          description="Spare requests belong to engineer accounts."
        />
        <AccessDenied copy="Holder accounts manage stock records under Inventory. They cannot open or create spare requests." />
      </div>
    );
  }

  const result = await fetchApi<RequestRow[]>("/api/requests?page=1&pageSize=100");
  const rows = result.ok ? result.data : [];
  const total = result.ok ? Number(result.meta?.total ?? rows.length) : 0;
  const lineStopped = rows.filter((r) => r.urgency === "LINE_STOPPED").length;

  return (
    <div>
      <PageHead
        eyebrow="Workspace / Live database / Signed-in scope"
        title="MY REQUESTS"
        description={
          user.role === "ENGINEER"
            ? `Spare requests filed under ${user.email}. Every other engineer's requests are hidden by the API. Open a request to run MA-1.2 and see its dimensions.`
            : "All spare requests in PostgreSQL, read as an administrator. Open a request to run MA-1.2 and see its dimensions."
        }
        actions={
          <Link href="/requests/new" className={btn.solid}>
            <Plus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2} />
            Find a spare
          </Link>
        }
        meta={[
          { label: "Total requests", value: result.ok ? String(total).padStart(2, "0") : "—" },
          { label: "Line stopped", value: result.ok ? String(lineStopped).padStart(2, "0") : "—" },
          { label: "Shown here", value: result.ok ? String(rows.length).padStart(2, "0") : "—" },
          { label: "Rule set", value: "MA-1.2" },
        ]}
      />

      {!result.ok ? (
        <EmptyState
          title="Requests unavailable"
          copy={`${result.message} No demo data is shown as a fallback.`}
          action={<Link href="/requests" className={`${btn.dark} px-3 py-1.5`}>Try again</Link>}
        />
      ) : (
        <RequestsBrowser rows={rows} />
      )}

      <DemoNote className="mt-4">
        Live register from PostgreSQL. Requests are scoped to the signed-in account.
        Matching runs only when you open a request. No stock is reserved and no holder
        is contacted from this page.
      </DemoNote>
    </div>
  );
}
