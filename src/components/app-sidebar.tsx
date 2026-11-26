import type { Permissions } from "@shared/types";
import { APP_VERSION } from "@shared/version";
import { Link, useRouterState } from "@tanstack/react-router";
import { MessageSquarePlus } from "lucide-react";
import { useState } from "react";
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
export function AppSidebar({ permissions }: { permissions: Permissions }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = visibleNavItems(permissions);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const { setOpenMobile } = useSidebar();

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild>
                <Link to="/">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary font-semibold text-primary-foreground text-xs">
                    TPS
                  </div>
                  <div className="flex flex-col leading-tight group-data-[collapsible=icon]:hidden">
                    <span className="font-semibold">TPS One</span>
                    <span className="text-muted-foreground text-xs">Berca</span>
                  </div>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {items.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={pathname.startsWith(item.to)}
                      tooltip={item.label}
                    >
                      <Link to={item.to}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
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
