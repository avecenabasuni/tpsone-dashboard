import { changelogBadgeVisible } from "@shared/changelog";
import { todayJakarta } from "@shared/dates";
import type { Permissions } from "@shared/types";
import { APP_VERSION } from "@shared/version";
import { Link, useRouterState } from "@tanstack/react-router";
import { MessageSquarePlus, Sparkle } from "lucide-react";
import { useEffect, useState } from "react";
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
export function AppSidebar({ permissions }: { permissions: Permissions }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = visibleNavItems(permissions);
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
                className="hover:bg-transparent group-data-[collapsible=icon]:size-12!"
              >
                <Link to="/">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-[11px] text-primary-foreground tracking-wide">
                    TPS
                  </div>
                  <div className="flex flex-col leading-tight group-data-[collapsible=icon]:hidden">
                    <span className="font-semibold text-base text-foreground tracking-tight">
                      TPS One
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
                        <Link to={item.to}>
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
