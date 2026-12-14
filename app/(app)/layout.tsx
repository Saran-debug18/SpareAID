import type { Metadata } from "next";
import { AppShell } from "@/components/navigation/app-shell";

export const metadata: Metadata = {
  title: {
    default: "SpareAid Console",
    template: "%s — SpareAid Console",
  },
  description:
    "SpareAid operations console demo: requests, deterministic matching, physical verification, inventory and reservations.",
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
