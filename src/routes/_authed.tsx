import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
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
  return (
    <>
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <span className="font-semibold tracking-tight">
            TPS One Dashboard
          </span>
          <span className="text-muted-foreground text-xs">
            Technical Product Specialist · Berca
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Outlet />
      </main>
    </>
  );
}
