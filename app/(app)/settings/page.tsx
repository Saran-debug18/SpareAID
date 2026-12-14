import type { Metadata } from "next";
import { PageHead } from "@/components/app/page-head";
import { SettingsPanel } from "@/components/settings/settings-panel";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  return (
    <div>
      <PageHead
        eyebrow="Workspace / Demo environment"
        title="SETTINGS"
        description="Profile, notification preferences and the limits of this demo build."
      />

      <SettingsPanel />
    </div>
  );
}
