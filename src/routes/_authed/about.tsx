import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authed/about")({
  beforeLoad: () => {
    throw redirect({
      to: "/settings",
      search: { tab: "about" },
      replace: true,
    });
  },
});
