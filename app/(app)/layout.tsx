import type { Metadata } from "next";
import { AppShell } from "@/components/navigation/app-shell";
import { requirePageUser } from "~/lib/auth";

export const metadata: Metadata = {
  title: {
    default: "SpareAid Console",
    template: "%s — SpareAid Console",
  },
  description:
    "SpareAid operations console: requests, deterministic matching, physical verification and inventory.",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser("/dashboard");

  return (
    <AppShell
      user={{
        name: user.name,
        email: user.email,
        role: user.role,
        holder: user.holder,
      }}
    >
      {children}
    </AppShell>
  );
}
