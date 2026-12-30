import { useQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  Outlet,
  redirect,
  useRouterState,
} from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { NAV_ITEMS } from "@/components/app-nav";
import { AppSidebar } from "@/components/app-sidebar";
import { CommandPalette } from "@/components/command-palette";
import { ConnectGooglePage } from "@/components/connect-google-page";
import { NoTenantPage } from "@/components/no-tenant-page";
import { RouteProgress } from "@/components/route-progress";
import { Topbar } from "@/components/topbar";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useChatDocked } from "@/hooks/use-chat-docked";
import { focusDestination } from "@/hooks/use-overlay-focus";
import { usePageTitle } from "@/hooks/use-page-title";
import { externalToolsEnabled } from "@/lib/external-tools";
import { googleStatusQueryOptions } from "@/lib/google-status";
import { loginDestination } from "@/lib/login-destination";
import { meQueryOptions, UnauthorizedError } from "@/lib/me";
import { selectionKey, subscribeSelection } from "@/lib/tenant-selection";

// Panel AI dimuat saat pertama kali dibuka, supaya AI SDK dan Streamdown tidak
// masuk bundle utama.
const ChatPanel = lazy(() => import("@/components/chat-panel"));
const trial = import.meta.env.VITE_RADAR_TRIAL === "true";
const requireWorkspace = !trial && externalToolsEnabled;

// Layout tanpa path untuk semua halaman yang wajib login. Guard memanggil
// `/api/me` (bukan hanya membaca cookie) supaya akun yang dinonaktifkan juga
// diarahkan ke /login. Keamanan data tetap ditegakkan API, bukan guard ini.
export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ context, location }) => {
    try {
      const me = await context.queryClient.fetchQuery(meQueryOptions);
      if (requireWorkspace) {
        await context.queryClient.ensureQueryData(googleStatusQueryOptions);
      }
      return { me };
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        throw redirect({
          to: "/login",
          search: { returnTo: loginDestination(location.href) },
          replace: true,
        });
      }
      throw error;
    }
  },
  component: AuthedLayout,
});

/**
 * Rail ikon jadi tampilan awal. Pilihan pengguna disimpan komponen sidebar di
 * cookie `sidebar_state`, jadi sidebar yang pernah dibuka tetap terbuka.
 */
function sidebarDefaultOpen(): boolean {
  return document.cookie.split("; ").includes("sidebar_state=true");
}

function ChatPending({ onClose }: { onClose: () => void }) {
  const wide = useChatDocked();
  useLayoutEffect(() => {
    if (!wide) return;
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [wide, onClose]);
  const status = (
    <p role="status" className="p-4 text-sm text-muted-foreground">
      Memuat RADAR AI…
    </p>
  );
  return wide ? (
    <aside
      id="radar-ai"
      className="sticky top-0 h-svh w-96 shrink-0 border-l glass-panel bg-card"
    >
      {status}
    </aside>
  ) : (
    <Dialog open onOpenChange={onClose}>
      <DialogContent id="radar-ai" aria-describedby={undefined}>
        <DialogTitle className="sr-only">RADAR AI</DialogTitle>
        {status}
      </DialogContent>
    </Dialog>
  );
}

function AuthedLayout() {
  const { me } = Route.useRouteContext();
  const selection = useSyncExternalStore(subscribeSelection, selectionKey);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const page = pathname.replace(/\/+$/, "");
  // Dashboard menentukan judul dari tab yang tampil setelah cek akses.
  usePageTitle(
    page === "/dashboard"
      ? undefined
      : page === "/me"
        ? "Report"
        : NAV_ITEMS.find(({ to }) => page === to || page.startsWith(`${to}/`))
            ?.label,
  );
  const committed = useRouterState({
    select: (s) => s.matches.at(-1)?.pathname,
  });
  const previous = useRef(committed);
  useLayoutEffect(() => {
    if (
      previous.current &&
      committed &&
      previous.current !== committed &&
      !document.querySelector('[role="dialog"][data-state="open"]')
    )
      focusDestination();
    previous.current = committed;
  }, [committed]);
  const scope = JSON.stringify([
    selection,
    me.actor.personnelId,
    me.actor.role,
    me.permissions,
    me.tenants.access,
    me.org,
  ]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // Tetap ter-mount setelah dibuka sekali; ChatPanel hanya disembunyikan saat
  // ditutup, jadi percakapan tidak hilang saat pindah halaman.
  const [chatMounted, setChatMounted] = useState(false);
  const chatTrigger = useRef<HTMLElement | null>(null);
  const { data: google } = useQuery({
    ...googleStatusQueryOptions,
    enabled: requireWorkspace,
  });

  // Tanpa Tenant_Akses semua halaman diganti Halaman_Belum_Terdaftar. Admin_Global
  // tetap boleh membuka Settings > Tim, supaya bisa membuat atau mengaktifkan
  // kembali Tenant (Req 9.6).
  const noTenant = me.tenants.access.length === 0;
  const adminTenantPage =
    me.permissions.manageTenants && pathname.startsWith("/settings");
  if (noTenant && !adminTenantPage) {
    return <NoTenantPage me={me} />;
  }
  // Sesi RADAR dan akses tim tetap diperiksa walaupun Gmail dan Calendar dinonaktifkan.
  if (requireWorkspace && google && google.status !== "connected") {
    return <ConnectGooglePage me={me} status={google.status} />;
  }

  return (
    <TooltipProvider delayDuration={300}>
      <SidebarProvider defaultOpen={sidebarDefaultOpen()}>
        <a
          href="#konten-utama"
          className="control-focus fixed top-2 left-2 z-50 -translate-y-[150%] rounded-lg bg-popover px-4 py-2 text-popover-foreground focus:translate-y-0"
        >
          Lewati navigasi
        </a>
        <AppSidebar me={me} />
        {/* min-w-0: tanpa ini flex item ikut melebar selebar tabel lebar (Funnel),
            sehingga seluruh halaman ter-scroll, bukan hanya tabelnya. */}
        <RouteProgress />
        <SidebarInset className="min-w-0">
          <Topbar
            me={me}
            onOpenPalette={() => setPaletteOpen(true)}
            chatOpen={chatOpen}
            onOpenChat={(trigger) => {
              chatTrigger.current = trigger;
              setChatMounted(true);
              setChatOpen(true);
            }}
          />
          <main
            id="konten-utama"
            tabIndex={-1}
            className="mx-auto w-full max-w-[1440px] has-[[data-funnel-view=kanban]]:max-w-none flex-1 scroll-mt-20 px-4 pt-4 pb-12 md:px-8"
          >
            {trial && (
              <p className="mb-4 rounded-lg bg-muted px-4 py-2 text-sm">
                <strong>Mode Uji Coba</strong> — Gunakan data fiktif. Integrasi
                eksternal dinonaktifkan.
              </p>
            )}
            {/* Only reset local state when the data scope changes. */}
            <div key={scope} className="motion-page">
              <Outlet />
            </div>
          </main>
        </SidebarInset>
        {chatMounted ? (
          <Suspense
            key={scope}
            fallback={
              chatOpen ? (
                <ChatPending
                  onClose={() => {
                    setChatOpen(false);
                    chatTrigger.current?.focus({ preventScroll: true });
                  }}
                />
              ) : null
            }
          >
            <ChatPanel
              open={chatOpen}
              triggerRef={chatTrigger}
              onOpenChange={setChatOpen}
            />
          </Suspense>
        ) : null}
        <CommandPalette
          key={scope}
          pathname={pathname}
          me={me}
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
        />
      </SidebarProvider>
    </TooltipProvider>
  );
}
