import type { GoogleStatus } from "@shared/google";
import type { MeResponse } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import {
  connectGoogleWorkspace,
  googleConnectErrorMessage,
} from "@/lib/google";
import { loginDestination } from "@/lib/login-destination";

/**
 * Halaman_Hubungkan_Google (Req 10.13, 10.14): mengganti seluruh halaman
 * selama status Google pengguna bukan `connected`. Tanpa tombol lewati.
 */
export function ConnectGooglePage({
  me,
  status,
}: {
  me: MeResponse;
  status: GoogleStatus;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const errorCode = new URLSearchParams(window.location.search).get("error");
  const reconnect = status === "reconnect_required";

  async function handleConnect() {
    setPending(true);
    const target = new URL(window.location.href);
    target.searchParams.delete("error");
    await connectGoogleWorkspace(
      loginDestination(target.pathname + target.search + target.hash),
    );
    setPending(false);
  }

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
    <main className="flex min-h-svh flex-col items-center justify-center p-6">
      <div className="flex max-w-md flex-col gap-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="mb-2 flex size-14 items-center justify-center rounded-xl bg-raised">
            <Mail className="size-6" />
          </span>
          <h1 className="font-medium text-2xl tracking-tight">
            {reconnect
              ? "Hubungkan ulang Google Workspace"
              : "Hubungkan Google Workspace"}
          </h1>
          <p className="text-muted-foreground text-sm">{me.actor.email}</p>
        </div>
        <p className="text-sm">
          {reconnect
            ? "Koneksi Gmail dan Google Calendar akun kantor Anda terputus. Hubungkan ulang untuk lanjut memakai RADAR."
            : "Sebelum memakai RADAR, hubungkan Gmail dan Google Calendar akun kantor Anda."}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground text-sm">
          <li>
            AI di RADAR membaca email dan kalender Anda untuk mencocokkan
            aktivitas dengan data project.
          </li>
          <li>
            Manager tim Anda bisa memakai AI untuk mencari dan membaca email
            serta event kalender di akun kerja Anda. Setiap akses dicatat.
          </li>
          <li>
            Akses hanya baca. RADAR tidak mengirim, mengubah, atau menghapus
            email dan event.
          </li>
          <li>Pilih akun Google yang sama dengan email login di atas.</li>
        </ul>
        {errorCode ? (
          <p className="text-destructive text-sm">
            {googleConnectErrorMessage(errorCode)}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button onClick={() => void handleConnect()} disabled={pending}>
            Hubungkan Google Workspace
          </Button>
          <Button variant="outline" onClick={() => void handleLogout()}>
            <LogOut />
            Keluar
          </Button>
        </div>
      </div>
    </main>
  );
}
