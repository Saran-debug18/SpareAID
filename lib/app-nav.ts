import {
  Activity,
  BadgeCheck,
  Boxes,
  CalendarClock,
  ClipboardList,
  LayoutDashboard,
  Search,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
};

export const navItems: NavItem[] = [
  {
    href: "/dashboard",
    label: "Overview",
    icon: LayoutDashboard,
    description: "Operations, requests and sourcing activity",
  },
  {
    href: "/requests/new",
    label: "Find a Spare",
    icon: Search,
    description: "Create a missing-part request",
  },
  {
    href: "/requests",
    label: "My Requests",
    icon: ClipboardList,
    description: "All requests and their match state",
  },
  {
    href: "/inventory",
    label: "Inventory",
    icon: Boxes,
    description: "Your records, quantities and checks",
  },
  {
    href: "/verification",
    label: "Verification",
    icon: BadgeCheck,
    description: "Holder answers and physical checks",
  },
  {
    href: "/reservations",
    label: "Reservations",
    icon: CalendarClock,
    description: "Holds, expiry and release",
  },
  {
    href: "/activity",
    label: "Activity Log",
    icon: Activity,
    description: "Chronological event record",
  },
  {
    href: "/settings",
    label: "Settings",
    icon: Settings,
    description: "Profile and demo preferences",
  },
];

export const routeLabels: Record<string, string> = {
  dashboard: "Overview",
  requests: "My Requests",
  new: "Find a Spare",
  matches: "Matches",
  inventory: "Inventory",
  verification: "Verification",
  reservations: "Reservations",
  activity: "Activity Log",
  settings: "Settings",
};

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
