import { todayJakarta } from "@shared/dates";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const health = useQuery({
    queryKey: queryKeys.health,
    queryFn: async () => {
      const res = await api.api.health.$get();
      if (!res.ok) throw new Error("Health check gagal");
      return res.json();
    },
  });

  const statusLabel = health.isPending
    ? "Memeriksa..."
    : health.isError
      ? "Gagal"
      : `${health.data?.status} · v${health.data?.version}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Selamat datang
        </h1>
        <p className="text-muted-foreground text-sm">
          Kerangka awal TPS One Dashboard. Fitur ditambahkan bertahap sesuai
          rencana implementasi.
        </p>
      </div>

      <Card className="max-w-md">
        <CardHeader>
          <CardTitle>Status API</CardTitle>
          <CardDescription>Hasil dari endpoint /api/health</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium">{statusLabel}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => health.refetch()}
            disabled={health.isFetching}
          >
            Muat ulang
          </Button>
        </CardContent>
      </Card>

      <p className="text-muted-foreground text-xs">
        Tanggal hari ini (Asia/Jakarta): {todayJakarta()}
      </p>
    </div>
  );
}
