import Link from "next/link";
import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { btn } from "@/components/app/button-styles";
import { DemoNote } from "@/components/app/empty-state";
import {
  VerificationConsole,
  type VerificationQueueItem,
} from "@/components/verification/verification-console";
import { requirePageUser } from "~/lib/auth";
import { getDb } from "~/lib/db";
import { listScopedVerifications } from "~/lib/verification/queries";

export const metadata: Metadata = {
  title: "Verification",
};

export const dynamic = "force-dynamic";

export default async function VerificationPage() {
  const user = await requirePageUser("/verification");
  let records: VerificationQueueItem[] = [];
  let loadError: string | null = null;
  if (user.role === "HOLDER" && !user.holderId) {
    loadError = "This holder account has no holder linked. Ask an administrator to link it.";
  } else {
    try {
      records = (await listScopedVerifications(getDb(), user)) as VerificationQueueItem[];
    } catch {
      loadError = "Verification records could not be loaded.";
    }
  }

  const pendingCount = records.filter((r) => r.status === "PENDING").length;
  const confirmedCount = records.filter(
    (r) => r.status === "CONFIRMED" || r.status === "PARTIALLY_AVAILABLE",
  ).length;
  const attentionCount = records.filter(
    (r) =>
      r.status === "NEEDS_CLARIFICATION" ||
      r.status === "UNAVAILABLE" ||
      r.status === "TIMED_OUT",
  ).length;

  return (
    <div>
      <PageHead
        eyebrow={`Physical checks / Live PostgreSQL / ${user.role}`}
        title="VERIFICATION QUEUE"
        description="Physical stock verification requests and recorded holder responses from PostgreSQL. Overdue pending requests time out automatically."
        actions={
          user.role === "HOLDER" ? (
            <Link href="/inventory" className={btn.outline}>
              Open inventory
            </Link>
          ) : (
            <Link href="/requests" className={btn.outline}>
              My requests
            </Link>
          )
        }
        meta={[
          { label: "Total checks", value: loadError ? "—" : String(records.length).padStart(2, "0") },
          { label: "Pending", value: loadError ? "—" : String(pendingCount).padStart(2, "0") },
          { label: "Confirmed", value: loadError ? "—" : String(confirmedCount).padStart(2, "0") },
          { label: "Timed out / issue", value: loadError ? "—" : String(attentionCount).padStart(2, "0") },
        ]}
      />

      <DemoNote className="mb-4" tone="accent">
        Telegram bot integration is NOT live in this environment. Only real database
        verification records are shown here; no simulated answers are generated.
      </DemoNote>

      <VerificationConsole
        records={records}
        userRole={user.role}
        loadError={loadError}
      />

      <p className="mt-4 border-t border-charcoal/15 pt-3 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
        Rules — only an explicit VerificationResponse from a holder updates physical
        stock verification quantities. Reservations remain independent of Telegram.
      </p>
    </div>
  );
}
