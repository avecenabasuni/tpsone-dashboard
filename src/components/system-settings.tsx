import { useQuery } from "@tanstack/react-query";
import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { InfoHint } from "@/components/info-hint";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { backupStatusText } from "@/lib/notification-text";
import { queryKeys } from "@/lib/query-keys";
import { QueryError } from "./query-error";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Jakarta",
});
const when = (at: number) => `${time.format(at)} WIB`;

function Service({
  title,
  ok,
  detail,
}: {
  title: string;
  ok: boolean | null;
  detail: string;
}) {
  const Icon = ok === null ? CircleHelp : ok ? CircleCheck : CircleAlert;
  return (
    <div className="flex items-start gap-3 border-t py-4 last:pb-0">
      <Icon
        aria-hidden
        className={`mt-0.5 size-5 shrink-0 ${ok === null ? "text-muted-foreground" : ok ? "text-primary" : "text-destructive"}`}
      />
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

export function SystemStatus() {
  const query = useQuery({
    queryKey: queryKeys.system,
    queryFn: () => unwrap(api.api.settings.system()),
    staleTime: 0,
    retry: false,
  });
  if (query.isError)
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  if (query.isPending) return <p role="status">Memeriksa layanan…</p>;
  const { checkedAt, googleConfigured, postgres, backup, datadog } = query.data;
  const recent =
    datadog.lastFailure && checkedAt - datadog.lastFailure < 300_000
      ? datadog.lastFailure
      : null;
  return (
    <Card className="gap-0 px-(--panel-space)">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-5">
        <div>
          <h2 className="font-semibold text-lg">Status Sistem</h2>
          <p role="status" className="mt-1 text-sm text-muted-foreground">
            {query.isFetching
              ? "Memeriksa layanan…"
              : `Terakhir diperiksa ${when(checkedAt)}`}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw aria-hidden /> Periksa lagi
        </Button>
      </header>
      <Service
        title="Google OAuth"
        ok={googleConfigured}
        detail={
          googleConfigured
            ? "Konfigurasi login tersedia. Pemeriksaan ini tidak menjalankan login Google."
            : "Lengkapi kredensial Google OAuth di server."
        }
      />
      <Service
        title="PostgreSQL"
        ok={postgres}
        detail={
          postgres
            ? "RADAR berhasil membaca data."
            : "Periksa koneksi database."
        }
      />
      <Service
        title="Datadog"
        ok={recent ? false : datadog.reachable}
        detail={
          datadog.reachable === false
            ? "Agent tidak dapat dijangkau. Periksa container Datadog."
            : recent
              ? `Pengiriman telemetri gagal pada ${when(recent)}. Periksa Agent dan log pengiriman.`
              : datadog.reachable
                ? "Port penerima Agent dapat dijangkau. Periksa data yang masuk di Datadog."
                : "Alamat penerima telemetri belum diatur."
        }
      />
      {datadog.url && (
        <Button asChild variant="link" className="mb-3 w-fit pl-8">
          <a href={datadog.url} target="_blank" rel="noreferrer">
            Buka Datadog <ExternalLink aria-hidden />
          </a>
        </Button>
      )}
      <Service
        title="Backup Database"
        ok={backup.state === "none" ? null : backup.state === "ok"}
        detail={
          backup.last
            ? backupStatusText(backup)
            : "Belum ada hasil backup. Periksa jadwal dan lokasi penyimpanan di server."
        }
      />
    </Card>
  );
}

const services = { smtp: "Email (SMTP)", ai: "RADAR AI", whatsapp: "WhatsApp" };
const actions: Record<string, string> = {
  create: "Menambah provider",
  update: "Mengubah pengaturan",
  delete: "Menghapus provider",
  test_connection: "Menguji koneksi",
  send_test: "Mengirim email percobaan",
  order: "Mengubah urutan provider",
  ai_model: "Mengubah model",
  ai_daily_limit: "Mengubah batas harian",
  ai_zdr_only: "Mengubah kebijakan penyimpanan data",
  configure: "Mengubah pengaturan",
  enable: "Mengaktifkan WhatsApp",
  disable: "Menonaktifkan WhatsApp",
  disconnect: "Memutuskan koneksi",
  map: "Menghubungkan grup",
  unmap: "Melepas grup",
  routines: "Mengubah jadwal grup",
  retry: "Mengulangi pemrosesan",
  purge: "Menghapus isi pesan",
};

export function IntegrationAudit() {
  const [service, setService] = useState("all");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: queryKeys.integrationAudit(service, page),
    queryFn: () =>
      unwrap(
        api.api.settings.audit({ query: { service, page: String(page) } }),
      ),
    staleTime: 0,
  });
  return (
    <Card className="gap-0 px-(--panel-space)">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-5">
        <div>
          <div className="flex min-w-0 items-center gap-1">
            <h2 className="font-semibold text-lg">Riwayat Audit</h2>
            <InfoHint label="Tentang Riwayat Audit">
              Riwayat ini mencatat perubahan pengaturan dan hasil uji integrasi.
            </InfoHint>
          </div>
        </div>
        <Select
          value={service}
          onValueChange={(value) => {
            setService(value);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-full sm:w-48" aria-label="Layanan">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua layanan</SelectItem>
            {Object.entries(services).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </header>
      {query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <p role="status">Memuat riwayat…</p>
      ) : (
        <>
          {!query.data.entries.length && (
            <p role="status">Belum ada aktivitas untuk layanan ini.</p>
          )}
          <ol>
            {query.data.entries.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-t py-4 text-sm [overflow-wrap:anywhere]"
              >
                <div className="min-w-0">
                  <h3 className="font-semibold">{services[entry.service]}</h3>
                  {entry.provider && (
                    <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
                      {entry.provider}
                    </p>
                  )}
                  <p className="mt-1">
                    {actions[entry.action] ?? "Mengubah integrasi"}
                    {entry.ok !== null && (
                      <span
                        className={
                          entry.ok
                            ? "ml-2 text-primary"
                            : "ml-2 text-destructive"
                        }
                      >
                        {entry.ok ? "Berhasil" : "Gagal"}
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-muted-foreground">{entry.actor}</p>
                </div>
                <time
                  className="text-muted-foreground"
                  dateTime={new Date(entry.at).toISOString()}
                >
                  {when(entry.at)}
                </time>
              </li>
            ))}
          </ol>
          {(page > 1 || query.data.more) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Button
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Sebelumnya
              </Button>
              <span className="text-sm">Halaman {page}</span>
              <Button
                variant="outline"
                disabled={!query.data.more}
                onClick={() => setPage(page + 1)}
              >
                Berikutnya
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
