import { createFileRoute, redirect } from "@tanstack/react-router";

// Landing per role (requirements 9.1): manager membuka Management View,
// staff membuka Dashboard Saya.
export const Route = createFileRoute("/_authed/")({
  beforeLoad: ({ context }) => {
    throw redirect({
      to: context.me.actor.role === "manager" ? "/dashboard" : "/me",
    });
  },
});
