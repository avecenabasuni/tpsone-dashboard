import type { MeResponse, Role } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { LogOut, Moon, Search, Sparkles, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { authClient } from "@/lib/auth-client";

const ROLE_LABELS: Record<Role, string> = {
  staff: "Staff",
  manager: "Manager",
};

export function roleLabel(role: Role, isAdmin: boolean): string {
  return isAdmin ? `${ROLE_LABELS[role]} · Admin` : ROLE_LABELS[role];
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** Topbar: toggle sidebar, command palette, tema, panel AI, dan user menu. */
export function Topbar({
  me,
  onOpenPalette,
  onOpenChat,
}: {
  me: MeResponse;
  onOpenPalette: () => void;
  onOpenChat: () => void;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { actor } = me;
  const tenantName = me.tenants.access[0]?.name;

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

  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 h-4" />
      <Button
        variant="outline"
        size="sm"
        className="w-full max-w-64 justify-start text-muted-foreground"
        onClick={onOpenPalette}
      >
        <Search />
        <span>Cari halaman...</span>
        <kbd className="ml-auto rounded border bg-muted px-1.5 font-mono text-[10px]">
          Ctrl K
        </kbd>
      </Button>
      <div className="ml-auto flex items-center gap-1">
        {tenantName ? (
          <span
            className="max-w-32 truncate px-2 text-muted-foreground text-xs"
            title={tenantName}
          >
            {tenantName}
          </span>
        ) : null}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Ganti tema"
              onClick={() => setTheme(isDark ? "light" : "dark")}
            >
              {isDark ? <Sun /> : <Moon />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {isDark ? "Mode terang" : "Mode gelap"}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Asisten AI"
              onClick={onOpenChat}
            >
              <Sparkles />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Asisten AI</TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
              aria-label="Menu pengguna"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-muted font-medium text-xs">
                {initials(actor.fullName)}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="flex flex-col gap-0.5">
              <span className="truncate">{actor.fullName}</span>
              <span className="truncate font-normal text-muted-foreground text-xs">
                {actor.email}
              </span>
              <span className="font-normal text-muted-foreground text-xs">
                {roleLabel(actor.role, actor.isAdmin)}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/profile">
                <User />
                Profil Saya
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void handleLogout()}>
              <LogOut />
              Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
