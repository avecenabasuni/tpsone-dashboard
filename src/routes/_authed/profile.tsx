import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

// Profil sekarang tab di Settings. Rute lama tetap ada untuk bookmark dan
// redirect connect Google lama (`/profile?error=<code>`).
export const Route = createFileRoute("/_authed/profile")({
  validateSearch: z.object({
    error: z.string().max(100).optional().catch(undefined),
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/settings",
      search: { tab: "profile", error: search.error },
      replace: true,
    });
  },
});
