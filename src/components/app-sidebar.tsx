import { APP_NAME } from "@shared/brand";
import { changelogBadgeVisible } from "@shared/changelog";
import { todayJakarta } from "@shared/dates";
import type { MeResponse } from "@shared/types";
import { APP_VERSION } from "@shared/version";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, MessageSquarePlus, Sparkle } from "lucide-react";
import { useEffect, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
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
import { syncChangelogBadgeAnimations } from "@/lib/changelog-badge";
import { visibleNavItems } from "./app-nav";

/**
 * Sidebar navigasi utama. Menu Settings dan Saran mengikuti flag izin dari
 * `/api/me`. Tombol "Kirim saran" tampil untuk semua pengguna.
 */
export function AppSidebar({ me }: { me: MeResponse }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = visibleNavItems(me);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const { setOpenMobile, state, openMobile } = useSidebar();
  // Dihitung ulang setiap render (termasuk saat pindah halaman), jadi badge
  // hilang sendiri setelah `CHANGELOG_BADGE_DAYS` hari tanpa deploy.
  const changelogIsNew = changelogBadgeVisible(todayJakarta());
  // Badge dan titik dipasang ulang saat sidebar diciutkan/dibuka atau sheet
  // mobile dibuka; samakan lagi fase animasinya dengan label di halaman.
  useEffect(() => {
    if (!changelogIsNew) return;
    // Nilai dibaca supaya efek jalan ulang saat bentuk badge berubah.
    void state;
    void openMobile;
    return syncChangelogBadgeAnimations();
  }, [changelogIsNew, state, openMobile]);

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
                  <div className="shrink-0">
                    <BrandMark />
                  </div>
                  <div className="flex flex-col leading-tight group-data-[collapsible=icon]:hidden">
                    <span className="font-semibold text-base text-foreground tracking-tight">
                      {APP_NAME}
                    </span>
                    <span className="text-muted-foreground text-xs">Berca</span>
                  </div>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup className="pt-4">
            <SidebarGroupContent>
              <SidebarMenu className="gap-2">
                {items.map((item) => {
                  const isNew = item.to === "/changelog" && changelogIsNew;
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        asChild
                        isActive={pathname.startsWith(item.to)}
                        tooltip={isNew ? `${item.label} · Baru` : item.label}
                      >
                        <Link to={item.to} aria-label={item.label}>
                          <item.icon />
                          <span>{item.label}</span>
                          {isNew && (
                            <span className="changelog-new-badge relative ml-auto inline-flex shrink-0 items-center gap-0.5 overflow-hidden rounded-full py-0.5 pr-2 pl-1.5 font-bold text-[11px] text-white leading-4 group-data-[collapsible=icon]:hidden">
                              <Sparkle className="size-3" strokeWidth={2.5} />
                              Baru
                            </span>
                          )}
                        </Link>
                      </SidebarMenuButton>
                      {isNew && (
                        // Sidebar diciutkan: badge diganti titik di pojok ikon.
                        <span
                          aria-hidden="true"
                          className="changelog-new-dot pointer-events-none absolute top-1 right-1 hidden size-2 rounded-full group-data-[collapsible=icon]:block"
                        />
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="pb-4">
          <SidebarMenu>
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
          {/* Versi aplikasi: kecil dan pudar, disembunyikan saat sidebar diciutkan. */}
          <span className="px-2 text-muted-foreground/70 text-xs tabular-nums group-data-[collapsible=icon]:hidden">
            v{APP_VERSION}
          </span>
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
      className="-right-3.5 -translate-y-1/2 absolute top-1/2 z-30 hidden size-7 items-center justify-center rounded-full bg-raised text-muted-foreground shadow-soft outline-none ring-1 ring-border backdrop-blur-md transition-[color,transform,box-shadow] duration-200 ease-enterprise hover:scale-105 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:flex"
    >
      <ChevronLeft
        className={`size-4 transition-transform duration-300 ease-enterprise ${expanded ? "" : "rotate-180"}`}
        aria-hidden="true"
      />
    </button>
  );
}
