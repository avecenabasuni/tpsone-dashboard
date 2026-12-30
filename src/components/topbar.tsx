import type { MeResponse } from "@shared/types";
import { MoonStar, Search, SunMedium } from "lucide-react";
import { useTheme } from "next-themes";
import { AiTrigger } from "@/components/ai-trigger";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { TenantPicker } from "@/components/tenant-picker";
import { Button } from "@/components/ui/button";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useScrolled } from "@/hooks/use-scrolled";
import { externalToolsEnabled } from "@/lib/external-tools";
import { cn } from "@/lib/utils";

export type TopbarProps = {
  me: MeResponse;
  onOpenPalette: () => void;
  chatOpen: boolean;
  onOpenChat: (trigger: HTMLButtonElement) => void;
};

export function Topbar({
  me,
  onOpenPalette,
  chatOpen,
  onOpenChat,
}: TopbarProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const scrolled = useScrolled();
  const { isMobile } = useSidebar();
  const team = <TenantPicker tenants={me.tenants} />;

  return (
    // Latar topbar hampir solid + blur supaya konten tidak tembus saat
    // di-scroll; garis bawah baru muncul setelah halaman bergeser.
    <header
      data-scrolled={scrolled}
      className={cn(
        "@container/topbar sticky top-0 z-20 flex h-14 shrink-0 items-center bg-(--topbar) px-1.5 min-[390px]:px-2.5 backdrop-blur-xl backdrop-saturate-150 md:h-[4.25rem] md:gap-1 md:px-4 xl:gap-3 xl:px-8",
        "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border after:opacity-0 after:transition-opacity after:duration-240 after:ease-enterprise data-[scrolled=true]:after:opacity-100",
      )}
    >
      {/* Desktop: tombol ciutkan ada di tengah tepi sidebar. */}
      <SidebarTrigger className="size-[44px] md:hidden" />
      {isMobile && team}
      <Button
        variant={isMobile ? "ghost" : "outline"}
        aria-label="Cari di RADAR"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={onOpenPalette}
        className={
          isMobile
            ? "ml-auto size-[44px] has-[>svg]:px-0"
            : "size-10 shrink-0 justify-center gap-3 bg-raised text-muted-foreground @2xl/topbar:w-auto @2xl/topbar:min-w-0 @2xl/topbar:max-w-xl @2xl/topbar:flex-1 @2xl/topbar:justify-start @2xl/topbar:px-4"
        }
      >
        <Search className="text-foreground max-md:size-[19px] max-md:stroke-[1.75]" />
        <span className="hidden truncate md:@2xl/topbar:inline">
          Cari di RADAR
        </span>
        <kbd className="ml-auto hidden font-sans text-xs md:@3xl/topbar:inline">
          {/Mac|iPhone|iPad/i.test(navigator.userAgent) ? "⌘ K" : "Ctrl K"}
        </kbd>
      </Button>

      <div className="max-md:contents ml-auto flex min-w-0 items-center gap-1 @2xl/topbar:gap-2 @2xl/topbar:pl-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="hidden md:inline-flex"
              aria-label="Ganti tema"
              aria-description={
                isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"
              }
              onClick={() => setTheme(isDark ? "light" : "dark")}
            >
              {isDark ? <SunMedium /> : <MoonStar />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {isDark ? "Mode terang" : "Mode gelap"}
          </TooltipContent>
        </Tooltip>
        {me.tenants.access.length > 0 ? <NotificationBell me={me} /> : null}
        {!isMobile && team}
      </div>
      {externalToolsEnabled && (
        <AiTrigger compact={isMobile} open={chatOpen} onOpen={onOpenChat} />
      )}
    </header>
  );
}
