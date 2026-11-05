import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { CommandPalette } from "@/components/command-palette";
import { ReconnectBanner } from "@/components/reconnect-banner";
import { Topbar } from "@/components/topbar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { meQueryOptions, UnauthorizedError } from "@/lib/me";

// Layout tanpa path untuk semua halaman yang wajib login. Guard memanggil
// `/api/me` (bukan hanya membaca cookie) supaya akun yang dinonaktifkan juga
// diarahkan ke /login. Keamanan data tetap ditegakkan API, bukan guard ini.
export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ context }) => {
    try {
      const me = await context.queryClient.fetchQuery(meQueryOptions);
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

function AuthedLayout() {
  const { me } = Route.useRouteContext();
  const [paletteOpen, setPaletteOpen] = useState(false);

  return (
    <TooltipProvider delayDuration={300}>
      <SidebarProvider>
        <AppSidebar permissions={me.permissions} />
        <SidebarInset>
          <Topbar me={me} onOpenPalette={() => setPaletteOpen(true)} />
          <main className="flex-1 px-4 py-6 md:px-6">
            <ReconnectBanner />
            <Outlet />
          </main>
        </SidebarInset>
        <CommandPalette
          permissions={me.permissions}
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
        />
      </SidebarProvider>
    </TooltipProvider>
  );
}
