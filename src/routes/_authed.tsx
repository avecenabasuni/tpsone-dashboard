import { useQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  Outlet,
  redirect,
  useRouterState,
} from "@tanstack/react-router";
import { lazy, Suspense, useRef, useState, useSyncExternalStore } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { CommandPalette } from "@/components/command-palette";
import { ConnectGooglePage } from "@/components/connect-google-page";
import { NoTenantPage } from "@/components/no-tenant-page";
import { RouteProgress } from "@/components/route-progress";
import { Topbar } from "@/components/topbar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { googleStatusQueryOptions } from "@/lib/google";
import { meQueryOptions, UnauthorizedError } from "@/lib/me";
import { selectionKey, subscribeSelection } from "@/lib/tenant-selection";

// Panel AI dimuat saat pertama kali dibuka, supaya AI SDK dan Streamdown tidak
// masuk bundle utama.
const ChatPanel = lazy(() => import("@/components/chat-panel"));

// Layout tanpa path untuk semua halaman yang wajib login. Guard memanggil
// `/api/me` (bukan hanya membaca cookie) supaya akun yang dinonaktifkan juga
// diarahkan ke /login. Keamanan data tetap ditegakkan API, bukan guard ini.
export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ context }) => {
    try {
      const me = await context.queryClient.fetchQuery(meQueryOptions);
      await context.queryClient.ensureQueryData(googleStatusQueryOptions);
      return { me };
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        throw redirect({ to: "/login", replace: true });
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

function AuthedLayout() {
  const { me } = Route.useRouteContext();
  const selection = useSyncExternalStore(subscribeSelection, selectionKey);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // Tetap ter-mount setelah dibuka sekali; ChatPanel hanya disembunyikan saat
  // ditutup, jadi percakapan tidak hilang saat pindah halaman.
  const [chatMounted, setChatMounted] = useState(false);
  // Prompt dari command bar AI di header; id naik tiap kirim supaya prompt
  // yang sama bisa dikirim ulang.
  const [pendingPrompt, setPendingPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const promptSeq = useRef(0);
  const { data: google } = useQuery(googleStatusQueryOptions);

  // Tanpa Tenant_Akses semua halaman diganti Halaman_Belum_Terdaftar. Admin_Global
  // tetap boleh membuka Settings > Tim, supaya bisa membuat atau mengaktifkan
  // kembali Tenant (Req 9.6).
  const noTenant = me.tenants.access.length === 0;
  const adminTenantPage =
    me.permissions.manageTenants && pathname.startsWith("/settings");
  if (noTenant && !adminTenantPage) {
    return <NoTenantPage me={me} />;
  }
  // Wajib terhubung untuk semua personnel aktif (Req 10.13).
  if (google && google.status !== "connected") {
    return <ConnectGooglePage me={me} status={google.status} />;
  }

  return (
    <TooltipProvider delayDuration={300}>
      <SidebarProvider defaultOpen={sidebarDefaultOpen()}>
        <AppSidebar me={me} />
        {/* min-w-0: tanpa ini flex item ikut melebar selebar tabel lebar (Funnel),
            sehingga seluruh halaman ter-scroll, bukan hanya tabelnya. */}
        <RouteProgress />
        <SidebarInset className="min-w-0">
          <Topbar
            me={me}
            onOpenPalette={() => setPaletteOpen(true)}
            onAsk={(text) => {
              setChatMounted(true);
              setChatOpen(true);
              promptSeq.current += 1;
              setPendingPrompt({ id: promptSeq.current, text: text.trim() });
            }}
          />
          <main
            data-dashboard={
              pathname === "/dashboard" || pathname === "/me" ? "" : undefined
            }
            className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-4 pb-12 md:px-8"
          >
            {/* key: halaman dipasang ulang saat Pilihan_Tenant berubah, supaya
                query key (yang diawali selectionKey) dihitung ulang; pathname
                ikut di key supaya fade motion-page berjalan tiap pindah halaman. */}
            <div key={`${selection}:${pathname}`} className="motion-page">
              <Outlet />
            </div>
          </main>
        </SidebarInset>
        {chatMounted ? (
          <Suspense fallback={null}>
            <ChatPanel
              open={chatOpen}
              onOpenChange={setChatOpen}
              pendingPrompt={pendingPrompt}
              onPromptConsumed={() => setPendingPrompt(null)}
            />
          </Suspense>
        ) : null}
        <CommandPalette
          key={selection}
          me={me}
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
        />
      </SidebarProvider>
    </TooltipProvider>
  );
}
