import { createFileRoute, redirect } from "@tanstack/react-router";

// Landing: semua role membuka Dashboard, yang memilih susunan sesuai role
// (Staff, SPV, Manager, atau eksekutif untuk GM dan Admin).
export const Route = createFileRoute("/_authed/")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
