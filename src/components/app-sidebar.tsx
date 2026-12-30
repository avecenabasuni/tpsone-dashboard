import { APP_NAME } from "@shared/brand";
import { changelogBadgeVisible } from "@shared/changelog";
import { todayJakarta } from "@shared/dates";
import type { MeResponse } from "@shared/types";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";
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
import { trackSelection } from "@/lib/selection-motion";
import { type NavItem, visibleNavItems } from "./app-nav";

/**
 * Sidebar navigasi utama. Menu Settings dan Saran mengikuti flag izin dari
 * `/api/me`. Tombol "Kirim saran" tampil untuk semua pengguna.
 */
export function AppSidebar({ me }: { me: MeResponse }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pending = useRouterState({
    select: (s) => (s.status === "pending" ? s.location.pathname : null),
  });
  const nav = visibleNavItems(me);
  const items = nav.filter((item) => !item.account);
  const accountItems = nav.filter((item) => item.account);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const { setOpenMobile, isMobile, openMobile } = useSidebar();
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!isMobile || !openMobile || !list) return;
    const update = () =>
      setMore(list.scrollTop + list.clientHeight < list.scrollHeight - 2);
    const observer = new ResizeObserver(update);
    observer.observe(list);
    list.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", update);
    };
  }, [isMobile, openMobile, list]);
  // Dihitung ulang setiap render (termasuk saat pindah halaman), jadi badge
  // hilang sendiri setelah `CHANGELOG_BADGE_DAYS` hari tanpa deploy.
  const changelogIsNew = changelogBadgeVisible(todayJakarta());

  function renderLink(item: NavItem) {
    return (
      <SidebarMenuItem key={item.to}>
        <SidebarMenuButton
          asChild
          isActive={pathname.startsWith(item.to)}
          tooltip={item.label}
        >
          <Link
            aria-busy={pending === item.to || undefined}
            to={item.to}
            onClick={() => setOpenMobile(false)}
            aria-label={item.label}
            aria-current={pathname.startsWith(item.to) ? "page" : undefined}
          >
            <item.icon />
            <span>{item.label}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }
  return (
    <>
      <Sidebar collapsible="icon" className="group-data-[side=left]:border-r-0">
        <SidebarHeader className="pt-4 max-md:pt-1 max-md:pr-14">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                asChild
                tooltip={APP_NAME}
                className="hover:bg-transparent group-data-[collapsible=icon]:size-12!"
              >
                <Link
                  to="/"
                  aria-label={APP_NAME}
                  onClick={() => setOpenMobile(false)}
                >
                  <BrandMark />
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent
          ref={setList}
          className="group-data-[collapsible=icon]:overflow-y-auto"
        >
          <SidebarGroup className="pt-4 md:pr-5 md:group-data-[collapsible=icon]:pr-2">
            <SidebarGroupContent>
              <SidebarMenu ref={trackSelection} className="gap-1">
                {items.map(renderLink)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        {isMobile && more && (
          <button
            type="button"
            className="flex min-h-10 items-center justify-center gap-1 text-primary text-xs"
            onClick={() => list?.scrollBy({ top: list.clientHeight * 0.8 })}
          >
            Menu Lainnya <ChevronDown className="size-4" />
          </button>
        )}
        <SidebarFooter className="pb-4">
          <SidebarAccount
            actor={me.actor}
            items={accountItems}
            changelogIsNew={changelogIsNew}
            onSuggest={() => {
              setOpenMobile(false);
              setSuggestionOpen(true);
            }}
          />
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
      className="-right-3.5 -translate-y-1/2 absolute top-1/2 z-30 hidden size-7 items-center justify-center rounded-sm bg-raised text-muted-foreground shadow-soft outline-none ring-1 ring-border backdrop-blur-md transition-colors duration-120 ease-enterprise hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:flex"
    >
      <ChevronLeft
        className={`size-4 motion-safe:transition-transform duration-150 ease-enterprise ${expanded ? "" : "rotate-180"}`}
        aria-hidden="true"
      />
    </button>
  );
}
