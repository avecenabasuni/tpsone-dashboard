import { worksWithDeals } from "@shared/tenant";
import type { MeResponse, Permissions } from "@shared/types";
import {
  Activity,
  Award,
  Filter,
  Inbox,
  Info,
  LayoutDashboard,
  Lightbulb,
  type LucideIcon,
  ScrollText,
  Settings,
  Target,
  User,
  Users,
} from "lucide-react";

export type NavItem = {
  to:
    | "/dashboard"
    | "/me"
    | "/funnel"
    | "/hoshin"
    | "/activities"
    | "/certifications"
    | "/team"
    | "/suggestions"
    | "/settings"
    | "/google-import"
    | "/changelog"
    | "/about";
  label: string;
  icon: LucideIcon;
  /** Ditampilkan di menu akun, tetap tersedia di pencarian global. */
  account?: boolean;
  /** Menu hanya tampil jika fungsi ini mengembalikan true. */
  visible?: (permissions: Permissions) => boolean;
  /** Isinya deal, jadi tidak berguna bagi orang yang hanya di tim Marketing. */
  deals?: boolean;
};

/** Menu utama aplikasi. Dipakai sidebar dan command palette. */
export const NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/me", label: "Laporan Saya", icon: User, deals: true },
  { to: "/funnel", label: "Funnel", icon: Filter, deals: true },
  { to: "/activities", label: "Aktivitas", icon: Activity },
  { to: "/certifications", label: "Sertifikasi", icon: Award },
  { to: "/google-import", label: "Update Inbox", icon: Inbox },
  { to: "/hoshin", label: "Hoshin Plan", icon: Target },
  { to: "/team", label: "Struktur Tim", icon: Users },
  { to: "/settings", label: "Pengaturan", icon: Settings, account: true },
  {
    to: "/suggestions",
    label: "Kelola Saran",
    icon: Lightbulb,
    account: true,
    visible: (p) => p.manageSuggestions,
  },
  { to: "/changelog", label: "Catatan Rilis", icon: ScrollText, account: true },
  { to: "/about", label: "Tentang RADAR", icon: Info, account: true },
];

export function visibleNavItems({
  permissions,
  tenants: { access },
}: Pick<MeResponse, "permissions" | "tenants">): NavItem[] {
  const deals = worksWithDeals(access);
  return NAV_ITEMS.filter(
    (item) =>
      (!item.visible || item.visible(permissions)) && (deals || !item.deals),
  );
}
