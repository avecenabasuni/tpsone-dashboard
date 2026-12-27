import { ROLE_LABELS } from "@shared/org";
import type { MeResponse } from "@shared/types";
import { APP_VERSION } from "@shared/version";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronsUpDown,
  LogOut,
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

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function SidebarAccount({ actor }: { actor: MeResponse["actor"] }) {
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
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-gradient font-semibold text-white text-xs">
            {initials(actor.fullName)}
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
        className="w-60"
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
