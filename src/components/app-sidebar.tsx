import type { Permissions } from "@shared/types";
import { APP_VERSION } from "@shared/version";
import { Link, useRouterState } from "@tanstack/react-router";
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
} from "@/components/ui/sidebar";
import { visibleNavItems } from "./app-nav";

/** Sidebar navigasi utama. Menu Settings mengikuti flag izin dari `/api/me`. */
export function AppSidebar({ permissions }: { permissions: Permissions }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = visibleNavItems(permissions);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/">
                <div className="flex size-8 items-center justify-center rounded-md bg-primary font-semibold text-primary-foreground text-xs">
                  TPS
                </div>
                <div className="flex flex-col leading-tight">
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
        {/* Versi aplikasi: kecil dan pudar, disembunyikan saat sidebar diciutkan. */}
        <span className="px-2 text-muted-foreground/70 text-xs tabular-nums group-data-[collapsible=icon]:hidden">
          v{APP_VERSION}
        </span>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
