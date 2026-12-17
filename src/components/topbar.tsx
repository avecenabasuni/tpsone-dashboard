import { APP_NAME } from "@shared/brand";
import { ROLE_LABELS, type Role } from "@shared/org";
import type { MeResponse } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { LogOut, Moon, Search, Sparkles, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { TenantPicker } from "@/components/tenant-picker";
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
import { useScrolled } from "@/hooks/use-scrolled";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export function roleLabel(role: Role): string {
  return ROLE_LABELS[role];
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
  const scrolled = useScrolled();

  return (
    // Latar topbar hampir solid + blur supaya konten tidak tembus saat
    // di-scroll; garis bawah baru muncul setelah halaman bergeser.
    <header
      data-scrolled={scrolled}
      className={cn(
        "sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 bg-(--topbar) px-4 backdrop-blur-xl backdrop-saturate-150 md:h-20 md:px-8",
        "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border after:opacity-0 after:transition-opacity after:duration-240 after:ease-enterprise data-[scrolled=true]:after:opacity-100",
      )}
    >
      {/* Desktop: tombol ciutkan ada di tengah tepi sidebar. */}
      <SidebarTrigger className="-ml-1 size-10 rounded-full bg-raised md:hidden" />
      <div className="hidden shrink-0 items-center gap-2 lg:flex">
        <span className="font-semibold text-lg tracking-tight">{APP_NAME}</span>
        <Separator orientation="vertical" className="h-4" />
        <span className="text-muted-foreground">Berca</span>
      </div>
      {/*
        Search mengisi ruang kosong sampai pemilih tim. Bingkai gradien
        beranimasi (.search-glow, index.css): garis warna berputar di outline,
        pendar lembut di sekitarnya, dan gelombang warna di tengah kolom.
      */}
      <div className="search-glow ml-auto shrink-0 sm:ml-0 sm:min-w-0 sm:flex-1 lg:ml-4">
        <Button
          variant="outline"
          aria-label="Cari halaman"
          className="search-glow-field relative isolate w-10 min-w-0 justify-center overflow-hidden px-0 text-muted-foreground hover:text-foreground sm:w-full sm:justify-start sm:px-5"
          onClick={onOpenPalette}
        >
          <Search />
          <span className="hidden sm:inline">Cari halaman...</span>
          <kbd className="ml-auto hidden rounded-full bg-muted px-2 py-0.5 font-medium font-sans text-[11px] sm:inline">
            Ctrl K
          </kbd>
        </Button>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:ml-auto">
        <TenantPicker tenants={me.tenants} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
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
              variant="outline"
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
            <Button variant="outline" size="icon" aria-label="Menu pengguna">
              <span className="font-semibold text-xs">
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
                {roleLabel(actor.role)}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/settings" search={{ tab: "profile" }}>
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
