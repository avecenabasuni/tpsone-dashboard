import { ROLE_LABELS } from "@shared/org";
import type { MeResponse } from "@shared/types";
import { APP_VERSION } from "@shared/version";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronsUpDown,
  LogOut,
  MessageSquarePlus,
  MoonStar,
  SunMedium,
  User,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton, useSidebar } from "@/components/ui/sidebar";
import { authClient } from "@/lib/auth-client";
import type { NavItem } from "./app-nav";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function SidebarAccount({
  actor,
  items,
  changelogIsNew,
  onSuggest,
}: {
  actor: MeResponse["actor"];
  items: NavItem[];
  changelogIsNew: boolean;
  onSuggest: () => void;
}) {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const { resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function handleLogout() {
    const result = await authClient.signOut();
    if (result.error) {
      toast.error("Gagal keluar. Silakan coba lagi.");
      return;
    }
    // Buang data pengguna sebelumnya dari cache sebelum kembali ke login.
    queryClient.clear();
    await navigate({ to: "/login", replace: true });
  }

  const isDark = resolvedTheme === "dark";
  const role = ROLE_LABELS[actor.role];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          size="lg"
          title={
            !isMobile && state === "collapsed" ? actor.fullName : undefined
          }
          aria-label={`Menu pengguna, ${actor.fullName}`}
          className="gap-2 px-2 data-[state=open]:bg-sidebar-accent"
        >
          <div className="relative grid size-9 shrink-0 place-items-center rounded-lg bg-brand-gradient font-semibold text-white text-xs">
            {initials(actor.fullName)}
            {changelogIsNew && (
              <span
                aria-hidden="true"
                className="absolute top-0 right-0 size-2 rounded-full bg-primary ring-2 ring-sidebar"
              />
            )}
          </div>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate font-medium text-foreground">
              {actor.fullName}
            </span>
            <span className="truncate text-xs">{role}</span>
          </span>
          <ChevronsUpDown
            className="group-data-[collapsible=icon]:hidden"
            aria-hidden="true"
          />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={!isMobile && state === "collapsed" ? "right" : "top"}
        align={isMobile || state === "expanded" ? "start" : "end"}
        sideOffset={8}
        className="w-60 max-md:[&_[role=menuitem]]:min-h-10"
      >
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate">{actor.fullName}</span>
          <span className="truncate font-normal text-muted-foreground text-xs">
            {actor.email}
          </span>
          <span className="font-normal text-muted-foreground text-xs">
            {role}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link
            to="/settings"
            search={{ tab: "profile" }}
            onClick={() => setOpenMobile(false)}
          >
            <User />
            Profil Saya
          </Link>
        </DropdownMenuItem>
        {items.map((item) => (
          <DropdownMenuItem key={item.to} asChild>
            <Link to={item.to} onClick={() => setOpenMobile(false)}>
              <item.icon />
              {item.label}
              {item.to === "/changelog" && changelogIsNew && (
                <span className="ml-auto text-primary text-xs">Baru</span>
              )}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={onSuggest}>
          <MessageSquarePlus />
          Kirim saran
        </DropdownMenuItem>
        <DropdownMenuItem
          className="md:hidden"
          onSelect={() => setTheme(isDark ? "light" : "dark")}
        >
          {isDark ? <SunMedium /> : <MoonStar />}
          {isDark ? "Mode terang" : "Mode gelap"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void handleLogout()}>
          <LogOut />
          Keluar
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="px-2 py-1 text-muted-foreground text-xs tabular-nums">
          RADAR v{APP_VERSION}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
