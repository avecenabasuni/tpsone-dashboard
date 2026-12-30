import type { GoogleAutoScan } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { autoScanQueryOptions, connectGoogleWorkspace } from "@/lib/google";
import { autoScanText } from "@/lib/notification-text";
import { queryKeys } from "@/lib/query-keys";

/** Sakelar pindai malam untuk akun sendiri, beserta hasil terakhirnya. */
export function GoogleAutoScanCard() {
  const query = useQuery(autoScanQueryOptions);

  if (query.isPending) return <Skeleton className="h-24 rounded-3xl" />;
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <AutoScanSwitch scan={query.data} />
        <AutoScanStatus scan={query.data} />
      </CardContent>
    </Card>
  );
}

function AutoScanSwitch({ scan }: { scan: GoogleAutoScan }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (enabled: boolean) =>
      unwrap(api.api["google-import"].auto.$put({ json: { enabled } })),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.google.autoScan, saved);
      toast.success(
        saved.enabled
          ? "Pemindaian otomatis diaktifkan."
          : "Pemindaian otomatis dinonaktifkan.",
      );
    },
    onError: async (error) => {
      toastApiError(error);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.google.autoScan,
      });
    },
  });

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          <label htmlFor="auto-scan" className="cursor-pointer">
            Pemindaian Otomatis
          </label>
        </h2>
        <Switch
          id="auto-scan"
          aria-describedby="auto-scan-hint"
          checked={mutation.isPending ? mutation.variables : scan.enabled}
          // Tetap bisa dimatikan walau koneksinya sudah putus.
          disabled={mutation.isPending || (!scan.connected && !scan.enabled)}
          onCheckedChange={(enabled) => mutation.mutate(enabled)}
        />
      </div>
      <p id="auto-scan-hint" className="text-sm text-muted-foreground">
        Jika diaktifkan, RADAR memindai agenda dan email hari sebelumnya setiap
        hari antara pukul 02.00 dan 06.30 WIB. RADAR mengirim judul, pengirim
        atau peserta, dan cuplikan email ke penyedia AI yang dipilih admin.
        RADAR hanya menerapkan usulan yang Anda setujui.
      </p>
    </>
  );
}

function AutoScanStatus({ scan }: { scan: GoogleAutoScan }) {
  const [connecting, setConnecting] = useState(false);
  const mustConnect = !scan.connected || scan.last_state === "reconnect";

  async function connect() {
    setConnecting(true);
    // Sukses mengalihkan browser ke Google, jadi tombolnya tetap nonaktif.
    await connectGoogleWorkspace("/google-import?tab=google");
    setConnecting(false);
  }

  if (!mustConnect) {
    return scan.enabled ? (
      <p className="text-sm">{autoScanText(scan)}</p>
    ) : null;
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm">
        {scan.enabled
          ? autoScanText({ ...scan, last_state: "reconnect" })
          : "Hubungkan Google Workspace dulu untuk mengaktifkannya."}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={connecting}
        onClick={() => void connect()}
      >
        {scan.enabled ? "Hubungkan ulang" : "Hubungkan Google"}
      </Button>
    </div>
  );
}
