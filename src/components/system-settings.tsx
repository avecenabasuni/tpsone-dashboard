import { useQuery } from "@tanstack/react-query";
import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";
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
import { LoadingBlock, Skeleton } from "./ui/skeleton";

const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Jakarta",
});
const when = (at: number) => `${time.format(at)} WIB`;

const panel = "@container w-full min-w-0 px-(--panel-space)";
const header =
  "grid items-center gap-x-6 gap-y-3 @lg:grid-cols-[minmax(0,1fr)_13rem]";
const control = "w-full @sm:w-52 @sm:justify-self-end";

function Service({
  title,
  ok,
  detail,
  url,
}: {
  title: string;
  ok: boolean | null;
  detail: string;
  url?: string | null;
}) {
  const Icon = ok === null ? CircleHelp : ok ? CircleCheck : CircleAlert;
  return (
    <section className={header}>
      <div className="grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
        <Icon
          aria-hidden
          className={`size-4 ${ok === null ? "text-muted-foreground" : ok ? "text-positive" : "text-destructive"}`}
        />
        <h3 className="font-semibold text-sm">{title}</h3>
        <p className="col-start-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {detail}
        </p>
      </div>
      {url && (
        <Button asChild variant="outline" className={control}>
          <a href={url} target="_blank" rel="noreferrer">
            Buka Datadog <ExternalLink aria-hidden />
          </a>
        </Button>
      )}
    </section>
  );
}

export function SystemStatus() {
  const query = useQuery({
    queryKey: queryKeys.system,
    queryFn: () => unwrap(api.api.settings.system()),
    staleTime: 0,
    retry: false,
  });
  if (!query.data)
    return (
      <Card className={panel}>
        <h2 className="font-semibold text-lg">Status Sistem</h2>
        {query.isError ? (
          <QueryError
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <LoadingBlock label="Memeriksa layanan…">
            <Skeleton className="h-56 w-full" />
          </LoadingBlock>
        )}
      </Card>
    );
  const { checkedAt, googleConfigured, postgres, backup, datadog } = query.data;
  const recent =
    datadog.lastFailure && checkedAt - datadog.lastFailure < 300_000
      ? datadog.lastFailure
      : null;
  return (
    <Card className={panel}>
      <header className={header}>
        <div>
          <h2 className="font-semibold text-lg">Status Sistem</h2>
          <p role="status" className="mt-1 text-xs text-muted-foreground">
            {query.isFetching
              ? "Memeriksa layanan…"
              : `Terakhir diperiksa ${when(checkedAt)}`}
          </p>
        </div>
        <Button
          variant="outline"
          className={control}
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw aria-hidden /> Periksa lagi
        </Button>
      </header>
      {query.isError && (
        <p role="alert" className="text-sm text-destructive">
          Pemeriksaan gagal. Status terakhir masih ditampilkan. Pilih Periksa
          lagi untuk mencoba kembali.
        </p>
      )}
      <div className="grid gap-4">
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
          url={datadog.url}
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
        <Service
          title="Backup Database"
          ok={backup.state === "none" ? null : backup.state === "ok"}
          detail={
            backup.last
              ? backupStatusText(backup)
              : "Belum ada hasil backup. Periksa jadwal dan lokasi penyimpanan di server."
          }
        />
      </div>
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
    <Card className={panel}>
      <header className={header}>
        <div className="grid gap-1">
          <h2 className="font-semibold text-lg">Riwayat Audit</h2>
          <p className="text-xs text-muted-foreground">
            Perubahan pengaturan dan hasil uji integrasi ditampilkan dari yang
            terbaru.
          </p>
        </div>
        <Select
          value={service}
          onValueChange={(value) => {
            setService(value);
            setPage(1);
          }}
        >
          <SelectTrigger className={control} aria-label="Layanan">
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
        <LoadingBlock label="Memuat riwayat…">
          <Skeleton className="h-48 w-full" />
        </LoadingBlock>
      ) : (
        <>
          {!query.data.entries.length && (
            <p role="status" className="text-sm text-muted-foreground">
              {service === "all"
                ? "Belum ada aktivitas integrasi."
                : "Belum ada aktivitas untuk layanan ini."}
            </p>
          )}
          <ol className="grid gap-4">
            {query.data.entries.map((entry) => (
              <li
                key={entry.id}
                className="grid min-w-0 items-start gap-x-5 gap-y-1 text-sm [overflow-wrap:anywhere] @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_13rem]"
              >
                <div className="grid gap-1">
                  <h3 className="font-semibold">{services[entry.service]}</h3>
                  {entry.provider && (
                    <p className="text-muted-foreground text-xs">
                      {entry.provider}
                    </p>
                  )}
                </div>
                <div className="grid gap-1">
                  <p>
                    {actions[entry.action] ?? "Mengubah integrasi"}{" "}
                    {entry.ok !== null && (
                      <span
                        className={
                          entry.ok
                            ? "ml-1 text-positive text-xs font-semibold"
                            : "ml-1 text-destructive text-xs font-semibold"
                        }
                      >
                        {entry.ok ? "Berhasil" : "Gagal"}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">{entry.actor}</p>
                </div>
                <time
                  className="text-xs text-muted-foreground tabular-nums @2xl:text-right"
                  dateTime={new Date(entry.at).toISOString()}
                >
                  {when(entry.at)}
                </time>
              </li>
            ))}
          </ol>
          {(page > 1 || query.data.more) && (
            <div className="grid grid-cols-2 items-center gap-2 @sm:flex @sm:justify-between">
              <Button
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Sebelumnya
              </Button>
              <span
                className="col-span-full row-start-1 text-center text-sm"
                aria-live="polite"
              >
                Halaman {page}
              </span>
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
