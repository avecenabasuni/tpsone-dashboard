import type { Role } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/_authed/")({
  component: HomePage,
});

const ROLE_LABELS: Record<Role, string> = {
  staff: "Staff",
  manager: "Manager",
};

// Halaman placeholder sesudah login. Landing per role (`/dashboard`, `/me`)
// menggantikannya di Task 8.4.
function HomePage() {
  const { me } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);

  const { actor } = me;
  const roleLabel = actor.isAdmin
    ? `${ROLE_LABELS[actor.role]} · Admin`
    : ROLE_LABELS[actor.role];

  async function handleLogout() {
    setPending(true);
    const result = await authClient.signOut();
    if (result.error) {
      setPending(false);
      toast.error("Gagal keluar. Silakan coba lagi.");
      return;
    }
    // Buang data pengguna sebelumnya dari cache sebelum kembali ke login.
    queryClient.clear();
    await navigate({ to: "/login", replace: true });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Halo, {actor.shortName}
        </h1>
        <p className="text-muted-foreground text-sm">
          Kerangka awal TPS One Dashboard. Fitur ditambahkan bertahap sesuai
          rencana implementasi.
        </p>
      </div>

      <Card className="max-w-md">
        <CardHeader>
          <CardTitle>{actor.fullName}</CardTitle>
          <CardDescription>{actor.email}</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium">{roleLabel}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            disabled={pending}
          >
            {pending ? "Keluar..." : "Logout"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
