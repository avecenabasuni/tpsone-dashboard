import type { MeResponse } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { LogOut, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/**
 * Halaman_Belum_Terdaftar: personnel aktif tanpa Tenant_Akses (Req 9.6, 16.4).
 * Tidak ada pesan khusus arsip. Admin_Global mendapat link ke Settings > Tim.
 */
export function NoTenantPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function handleLogout() {
    const result = await authClient.signOut();
    if (result.error) {
      toast.error("Gagal keluar. Silakan coba lagi.");
      return;
    }
    queryClient.clear();
    await navigate({ to: "/login", replace: true });
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="flex max-w-md flex-col items-center gap-2">
        <Users className="size-8 text-muted-foreground" />
        <h1 className="font-semibold text-xl">
          Belum terdaftar di tim mana pun. Hubungi admin.
        </h1>
        <p className="text-muted-foreground text-sm">{me.actor.email}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {me.permissions.manageTenants ? (
          <Button asChild variant="outline">
            <Link to="/settings/tenants">Settings &gt; Tim</Link>
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => void handleLogout()}>
          <LogOut />
          Logout
        </Button>
      </div>
    </main>
  );
}
