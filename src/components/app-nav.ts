import type { Permissions } from "@shared/types";
import {
  Activity,
  Award,
  Filter,
  LayoutDashboard,
  type LucideIcon,
  Settings,
  Users,
} from "lucide-react";

export type NavItem = {
  to:
    | "/dashboard"
    | "/funnel"
    | "/activities"
    | "/certifications"
    | "/team"
    | "/settings";
  label: string;
  icon: LucideIcon;
  /** Menu hanya tampil jika fungsi ini mengembalikan true. */
  visible?: (permissions: Permissions) => boolean;
};

/** Menu utama aplikasi. Dipakai sidebar dan command palette. */
export const NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/funnel", label: "Funnel", icon: Filter },
  { to: "/activities", label: "Aktivitas", icon: Activity },
  { to: "/certifications", label: "Sertifikasi", icon: Award },
  { to: "/team", label: "Tim", icon: Users },
  {
    to: "/settings",
    label: "Settings",
    icon: Settings,
    visible: (p) => p.manageProducts || p.manageSettings,
  },
];

export function visibleNavItems(permissions: Permissions): NavItem[] {
  return NAV_ITEMS.filter((item) => item.visible?.(permissions) ?? true);
}
