import {
  Activity,
  BadgeCheck,
  Boxes,
  CalendarClock,
  ClipboardList,
  LayoutDashboard,
  Search,
  Settings,
  Upload,
  type LucideIcon,
} from "lucide-react";

export type AppRole = "ENGINEER" | "HOLDER" | "ADMIN" | "COORDINATOR";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
  group: "Operations" | "Network" | "Records";
  roles: AppRole[];
};

const ALL_ROLES: AppRole[] = ["ENGINEER", "HOLDER", "ADMIN", "COORDINATOR"];

export const navItems: NavItem[] = [
  {
    href: "/dashboard",
    label: "Overview",
    icon: LayoutDashboard,
    description: "Operations, requests and sourcing activity",
    group: "Operations",
    roles: ALL_ROLES,
  },
  {
    href: "/requests/new",
    label: "Find a Spare",
    icon: Search,
    description: "Create a missing-part request",
    group: "Operations",
    roles: ["ENGINEER", "ADMIN"],
  },
  {
    href: "/requests",
    label: "My Requests",
    icon: ClipboardList,
    description: "All requests and their match state",
    group: "Operations",
    roles: ["ENGINEER", "ADMIN"],
  },
  {
    href: "/inventory",
    label: "Inventory",
    icon: Boxes,
    description: "Your records, quantities and checks",
    group: "Network",
    roles: ["HOLDER", "ADMIN"],
  },
  {
    href: "/inventory/import",
    label: "Import Stock",
    icon: Upload,
    description: "Upload Excel or CSV and review extracted rows",
    group: "Network",
    roles: ["HOLDER"],
  },
  {
    href: "/verification",
    label: "Verification",
    icon: BadgeCheck,
    description: "Holder answers and physical checks",
    group: "Network",
    roles: ALL_ROLES,
  },
  {
    href: "/reservations",
    label: "Reservations",
    icon: CalendarClock,
    description: "Holds, expiry and release",
    group: "Network",
    roles: ALL_ROLES,
  },
  {
    href: "/activity",
    label: "Activity Log",
    icon: Activity,
    description: "Chronological event record",
    group: "Records",
    roles: ALL_ROLES,
  },
  {
    href: "/settings",
    label: "Settings",
    icon: Settings,
    description: "Profile and account",
    group: "Records",
    roles: ALL_ROLES,
  },
];

export const navGroups: NavItem["group"][] = ["Operations", "Network", "Records"];

export function navItemsForRole(role: string): NavItem[] {
  return navItems.filter((item) => (item.roles as string[]).includes(role));
}

export function roleLabel(role: string): string {
  switch (role) {
    case "ADMIN":
      return "Administrator";
    case "HOLDER":
      return "Holder account";
    case "ENGINEER":
      return "Maintenance engineer";
    case "COORDINATOR":
      return "Coordinator";
    default:
      return role;
  }
}

export const routeLabels: Record<string, string> = {
  dashboard: "Overview",
  requests: "My Requests",
  new: "Find a Spare",
  matches: "Matches",
  inventory: "Inventory",
  import: "Import Stock",
  verification: "Verification",
  reservations: "Reservations",
  activity: "Activity Log",
  settings: "Settings",
  login: "Sign in",
  signup: "Create account",
};

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
