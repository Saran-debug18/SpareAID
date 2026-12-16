import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { SettingsPanel } from "@/components/settings/settings-panel";
import { requirePageUser } from "~/lib/auth";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser("/settings");

  return (
    <div>
      <PageHead
        eyebrow="Workspace / Signed-in account"
        title="SETTINGS"
        description="Your SpareAid profile, the role the server has assigned and local notification preferences."
      />

      <SettingsPanel
        user={{
          name: user.name,
          email: user.email,
          role: user.role,
          holder: user.holder
            ? { code: user.holder.code, name: user.holder.name }
            : null,
        }}
      />
    </div>
  );
}
