import { APP_NAME } from "@shared/brand";
import { changelogBadgeVisible } from "@shared/changelog";
import { todayJakarta } from "@shared/dates";
import type { MeResponse } from "@shared/types";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, MessageSquarePlus } from "lucide-react";
import { useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import { SidebarAccount } from "@/components/sidebar-account";
import { SuggestionDialog } from "@/components/suggestion-dialog";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { visibleNavItems } from "./app-nav";

/**
 * Sidebar navigasi utama. Menu Settings dan Saran mengikuti flag izin dari
 * `/api/me`. Tombol "Kirim saran" tampil untuk semua pengguna.
 */
export function AppSidebar({ me }: { me: MeResponse }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const nav = visibleNavItems(me);
  const items = nav.filter((item) => item.to !== "/changelog");
  const releases = nav.find((item) => item.to === "/changelog");
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const { setOpenMobile } = useSidebar();
  // Dihitung ulang setiap render (termasuk saat pindah halaman), jadi badge
  // hilang sendiri setelah `CHANGELOG_BADGE_DAYS` hari tanpa deploy.
  const changelogIsNew = changelogBadgeVisible(todayJakarta());

  function renderLink(item: (typeof nav)[number]) {
    const isNew = item.to === "/changelog" && changelogIsNew;
    return (
      <SidebarMenuItem
        key={item.to}
        className={
          ["/funnel", "/hoshin", "/team"].includes(item.to)
            ? "mt-1 border-border/70 border-t pt-3"
            : undefined
        }
      >
        <SidebarMenuButton
          asChild
          isActive={pathname.startsWith(item.to)}
          tooltip={isNew ? `${item.label} terbaru` : item.label}
        >
          <Link
            to={item.to}
            onClick={() => setOpenMobile(false)}
            aria-label={item.label}
            aria-current={pathname.startsWith(item.to) ? "page" : undefined}
          >
            <item.icon />
            <span>{item.label}</span>
            {isNew && (
              <span className="ml-auto text-primary text-xs group-data-[collapsible=icon]:hidden">
                Baru
              </span>
            )}
          </Link>
        </SidebarMenuButton>
        {isNew && (
          // Sidebar diciutkan: badge diganti titik di pojok ikon.
          <span
            aria-hidden="true"
            className="bg-brand pointer-events-none absolute top-1 right-1 hidden size-2 rounded-xs group-data-[collapsible=icon]:block"
          />
        )}
      </SidebarMenuItem>
    );
  }
  return (
    <>
      <Sidebar collapsible="icon" className="group-data-[side=left]:border-r-0">
        <SidebarHeader className="pt-4">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                asChild
                tooltip={APP_NAME}
                className="hover:bg-transparent group-data-[collapsible=icon]:size-12!"
              >
                <Link to="/" aria-label={APP_NAME}>
                  <BrandMark />
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent className="group-data-[collapsible=icon]:overflow-y-auto">
          <SidebarGroup className="pt-4">
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {items.map(renderLink)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="pb-4">
          <SidebarMenu>
            {releases && renderLink(releases)}
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="Kirim saran"
                aria-label="Kirim saran"
                onClick={() => {
                  setOpenMobile(false);
                  setSuggestionOpen(true);
                }}
              >
                <MessageSquarePlus />
                <span>Kirim saran</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="border-t pt-2">
            <SidebarAccount actor={me.actor} />
          </div>
        </SidebarFooter>
        <SidebarRail />
        <SidebarEdgeToggle />
      </Sidebar>
      {/* Di luar Sidebar: di mobile Sidebar berupa Sheet yang di-unmount saat
          ditutup, jadi dialog di dalamnya ikut hilang. */}
      <SuggestionDialog
        open={suggestionOpen}
        onOpenChange={setSuggestionOpen}
      />
    </>
  );
}

/**
 * Tombol ciutkan/lebarkan sidebar di tengah tepi kanan sidebar (desktop).
 * Di layar kecil sidebar berupa sheet yang dibuka dari tombol di topbar.
 */
function SidebarEdgeToggle() {
  const { state, toggleSidebar } = useSidebar();
  const expanded = state === "expanded";
  return (
    <button
      type="button"
      onClick={toggleSidebar}
      aria-label={expanded ? "Ciutkan sidebar" : "Lebarkan sidebar"}
      aria-expanded={expanded}
      title={
        expanded ? "Ciutkan sidebar (Ctrl+B)" : "Lebarkan sidebar (Ctrl+B)"
      }
      className="-right-3.5 -translate-y-1/2 absolute top-1/2 z-30 hidden size-7 items-center justify-center rounded-sm bg-raised text-muted-foreground shadow-soft outline-none ring-1 ring-border backdrop-blur-md transition-[color,transform,box-shadow] duration-200 ease-enterprise hover:scale-105 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:flex"
    >
      <ChevronLeft
        className={`size-4 transition-transform duration-300 ease-enterprise ${expanded ? "" : "rotate-180"}`}
        aria-hidden="true"
      />
    </button>
  );
}
