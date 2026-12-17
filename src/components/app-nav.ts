import type { Permissions } from "@shared/types";
import {
  Activity,
  Award,
  Filter,
  KeyRound,
  LayoutDashboard,
  Lightbulb,
  type LucideIcon,
  ScrollText,
  Settings,
  User,
  Users,
} from "lucide-react";

export type NavItem = {
  to:
    | "/dashboard"
    | "/me"
    | "/funnel"
    | "/activities"
    | "/certifications"
    | "/team"
    | "/suggestions"
    | "/settings"
    | "/api-providers"
    | "/changelog";
  label: string;
  icon: LucideIcon;
  /** Menu hanya tampil jika fungsi ini mengembalikan true. */
  visible?: (permissions: Permissions) => boolean;
};

/** Menu utama aplikasi. Dipakai sidebar dan command palette. */
export const NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/me", label: "Dashboard Saya", icon: User },
  { to: "/funnel", label: "Funnel", icon: Filter },
  { to: "/activities", label: "Aktivitas", icon: Activity },
  { to: "/certifications", label: "Sertifikasi", icon: Award },
  { to: "/team", label: "Tim", icon: Users },
  {
    to: "/suggestions",
    label: "Saran",
    icon: Lightbulb,
    visible: (p) => p.manageSuggestions,
  },
  {
    to: "/settings",
    label: "Settings",
    icon: Settings,
    visible: (p) => p.manageProducts || p.manageSettings,
  },
  {
    to: "/api-providers",
    label: "API",
    icon: KeyRound,
    visible: (p) => p.manageAiProviders,
  },
  { to: "/changelog", label: "Changelog", icon: ScrollText },
];

export function visibleNavItems(permissions: Permissions): NavItem[] {
  return NAV_ITEMS.filter((item) => item.visible?.(permissions) ?? true);
}
