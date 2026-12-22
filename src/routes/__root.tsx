import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { Toaster } from "@/components/ui/sonner";

type RouterContext = {
  queryClient: QueryClient;
};

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
});

function RootLayout() {
  // Tanpa latar sendiri: mesh kanvas di <body> harus terlihat di balik kaca.
  return (
    <div className="min-h-svh text-foreground">
      <Outlet />
      <Toaster />
    </div>
  );
}
