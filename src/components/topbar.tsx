import { APP_NAME } from "@shared/brand";
import { ROLE_LABELS, type Role } from "@shared/org";
import type { MeResponse } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  LogOut,
  MoonStar,
  Search,
  SunMedium,
  User,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { AiCommandBar } from "@/components/ai-command-bar";
import { NotificationBell } from "@/components/notifications/notification-bell";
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

export type TopbarProps = {
  me: MeResponse;
  /** Buka pencarian global (Ctrl K). */
  onOpenPalette: () => void;
  /** Kirim perintah ke RADAR AI; string kosong hanya membuka panel. */
  onAsk: (prompt: string) => void;
};

/**
 * Topbar: workspace, command bar Agentic AI, navigasi (palet), lingkup data,
 * tema, dan chip pengguna.
 */
export function Topbar({ me, onOpenPalette, onAsk }: TopbarProps) {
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
        "sticky top-0 z-20 flex h-16 shrink-0 items-center gap-2 bg-(--topbar) px-4 backdrop-blur-xl backdrop-saturate-150 sm:gap-3 md:h-20 md:px-8",
        "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border after:opacity-0 after:transition-opacity after:duration-240 after:ease-enterprise data-[scrolled=true]:after:opacity-100",
      )}
    >
      {/* Desktop: tombol ciutkan ada di tengah tepi sidebar. */}
      <SidebarTrigger className="-ml-1 size-10 rounded-full bg-raised md:hidden" />
      <nav
        aria-label="Ruang kerja"
        className="hidden shrink-0 items-center gap-2 text-sm lg:flex"
      >
        <span className="text-muted-foreground">Berca</span>
        <ChevronRight
          className="size-3.5 text-muted-foreground/60"
          aria-hidden="true"
        />
        <span className="font-semibold tracking-tight">{APP_NAME}</span>
      </nav>
      {/* Command bar Agentic AI: bingkai safir beranimasi (.ai-glow, index.css). */}
      <AiCommandBar onAsk={onAsk} />
      <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
        <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-raised p-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-9"
                aria-label="Pencarian global (Ctrl K)"
                aria-keyshortcuts="Control+K Meta+K"
                onClick={onOpenPalette}
              >
                <Search />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Pencarian global (Ctrl K)</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="hidden size-9 md:inline-flex"
                aria-label="Ganti tema"
                onClick={() => setTheme(isDark ? "light" : "dark")}
              >
                {isDark ? <SunMedium /> : <MoonStar />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {isDark ? "Mode terang" : "Mode gelap"}
            </TooltipContent>
          </Tooltip>
        </div>
        {me.tenants.access.length > 0 ? <NotificationBell me={me} /> : null}
        <TenantPicker tenants={me.tenants} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              aria-label={`Menu pengguna, ${actor.fullName}`}
              className="h-10 gap-2 px-1 max-lg:has-[>svg]:px-1 lg:pr-3"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-gradient font-semibold text-white text-xs">
                {initials(actor.fullName)}
              </span>
              <span className="hidden min-w-0 flex-col items-start text-left leading-tight lg:flex">
                <span className="max-w-32 truncate font-medium text-sm">
                  {actor.fullName}
                </span>
                <span className="text-[13px] text-muted-foreground">
                  {roleLabel(actor.role)}
                </span>
              </span>
              <ChevronDown
                className="hidden size-4 opacity-50 lg:block"
                aria-hidden="true"
              />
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
              Keluar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
