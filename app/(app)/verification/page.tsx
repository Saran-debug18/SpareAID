import type { Metadata } from "next";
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

  return (
    <div>
      <VerificationConsole
        records={records}
        userRole={user.role}
        loadError={loadError}
        noteBanner={
          <DemoNote className="mb-4" tone="accent">
            Physical stock verification works directly inside SpareAid. Holders can inspect
            and confirm stock in-app; Telegram delivery and replies appear in the same
            shared timeline when connected.
          </DemoNote>
        }
      />

      <p className="mt-4 border-t border-charcoal/15 pt-3 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
        Rules — only an explicit Verification Response from a holder updates physical
        stock verification quantities. Plain timeline notes never modify stock. Reservations
        remain independent of Telegram.
      </p>
    </div>
  );
}
