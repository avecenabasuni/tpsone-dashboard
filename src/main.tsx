import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { ThemeProvider } from "next-themes";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { NotFound, RouteError } from "@/components/route-error";
import { meQueryOptions } from "@/lib/me";
import { selectionKey, setSelectionRecovery } from "@/lib/tenant-selection";
import { routeTree } from "./routeTree.gen";
import "./index.css";

const queryClient = new QueryClient();

// Pilihan_Tenant basi (403 dari server): muat ulang /api/me, yang mengisi
// ulang pilihan di memori, lalu ulangi semua query bila pilihannya berubah.
setSelectionRecovery(async () => {
  const before = selectionKey();
  await queryClient.fetchQuery({ ...meQueryOptions, staleTime: 0 });
  if (selectionKey() !== before) await queryClient.invalidateQueries();
});

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: NotFound,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

if (
  import.meta.env.PROD &&
  import.meta.env.VITE_DD_RUM_APPLICATION_ID &&
  import.meta.env.VITE_DD_RUM_CLIENT_TOKEN
) {
  void import("./lib/rum")
    .then(({ startRum }) => startRum(router.routesByPath))
    .catch(() => console.warn("Pemantauan performa RADAR tidak tersedia."));
}

if (import.meta.env.VITE_RADAR_PERF === "true") {
  void import("./lib/local-performance")
    .then(({ observePerformance }) => observePerformance(router))
    .catch(() => console.warn("Pengukuran performa lokal tidak tersedia."));
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Elemen #root tidak ditemukan");
}

createRoot(rootElement).render(
  <StrictMode>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
