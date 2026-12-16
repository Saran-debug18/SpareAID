import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { ActivityLog } from "@/components/activity/activity-log";
import { requirePageUser } from "~/lib/auth";
import type { ActivityItemDto } from "~/lib/console/queries";
import { fetchApi } from "~/lib/server-api";

export const metadata: Metadata = {
  title: "Activity log",
};

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const user = await requirePageUser("/activity");
  const result = await fetchApi<ActivityItemDto[]>("/api/activity?page=1&pageSize=50");
  const items = result.ok ? result.data : [];
  const total = result.ok ? Number(result.meta?.total ?? items.length) : 0;

  const verificationCount = items.filter((e) => e.group === "verification").length;
  const reservationCount = items.filter((e) => e.group === "reservations").length;

  return (
    <div>
      <PageHead
        eyebrow={`Records / Live PostgreSQL / ${user.role}`}
        title="ACTIVITY LOG"
        description="A chronological audit record of requests, stock updates, reservations, and verification events scoped to your account."
        meta={[
          { label: "Total events", value: result.ok ? String(total).padStart(2, "0") : "—" },
          { label: "Shown", value: result.ok ? String(items.length).padStart(2, "0") : "—" },
          { label: "Verifications", value: result.ok ? String(verificationCount).padStart(2, "0") : "—" },
          { label: "Reservations", value: result.ok ? String(reservationCount).padStart(2, "0") : "—" },
        ]}
      />

      <ActivityLog
        initialItems={items}
        initialTotal={total}
        loadError={result.ok ? null : result.message}
        userRole={user.role}
      />

      <p className="mt-5 border-t border-charcoal/15 pt-3 font-mono text-[8px] uppercase leading-relaxed tracking-label text-charcoal/40">
        Append-only audit entries from PostgreSQL. Scoped to your signed-in role and
        linked entities.
      </p>
    </div>
  );
}
