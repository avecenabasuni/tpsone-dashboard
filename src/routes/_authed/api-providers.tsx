import { createFileRoute, redirect } from "@tanstack/react-router";

// Menu API sekarang tab "API & AI" di Settings. Rute lama tetap ada untuk bookmark.
export const Route = createFileRoute("/_authed/api-providers")({
  beforeLoad: () => {
    throw redirect({ to: "/settings", search: { tab: "api" }, replace: true });
  },
});
