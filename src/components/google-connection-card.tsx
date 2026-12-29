import { toJakartaDate } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import type { GoogleStatus } from "@shared/google";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, Mail } from "lucide-react";
import { useState } from "react";
import { InfoHint } from "@/components/info-hint";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { connectGoogleWorkspace, googleStatusQueryOptions } from "@/lib/google";
import { queryKeys } from "@/lib/query-keys";

const STATUS_LABEL: Record<GoogleStatus, string> = {
  not_connected: "Belum terhubung",
  connected: "Terhubung",
  reconnect_required: "Hubungkan ulang",
};

const STATUS_VARIANT: Record<
  GoogleStatus,
  "secondary" | "default" | "destructive"
> = {
  not_connected: "secondary",
  connected: "default",
  reconnect_required: "destructive",
};

/** Kartu koneksi Google Workspace: status, tombol connect, dan tes koneksi. */
export function GoogleConnectionCard() {
  const queryClient = useQueryClient();
  const query = useQuery(googleStatusQueryOptions);
  const [connecting, setConnecting] = useState(false);

  const test = useMutation({
    mutationFn: () => unwrap(api.api.google.test.$post()),
    onError: async (error) => {
      toastApiError(error);
      // 409 google_reconnect_required mengubah status.
      await queryClient.invalidateQueries({
        queryKey: queryKeys.google.status,
      });
    },
  });

  async function handleConnect() {
    setConnecting(true);
    // Sukses mengalihkan browser ke Google, jadi `connecting` tidak dikembalikan.
    await connectGoogleWorkspace();
    setConnecting(false);
  }

  const status = query.data?.status;

  return (
    <Card
      className={status === "connected" ? "max-w-xl" : "order-first max-w-xl"}
    >
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <CardTitle>Google Workspace</CardTitle>
            <InfoHint label="Tentang Google Workspace">
              RADAR mencari bukti aktivitas di email dan agenda Anda.
            </InfoHint>
          </div>
          {status ? (
            <Badge variant={STATUS_VARIANT[status]}>
              {STATUS_LABEL[status]}
            </Badge>
          ) : null}
        </div>
        <CardDescription>
          Akses hanya baca ke Gmail dan Google Calendar.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {query.isPending ? (
          <LoadingBlock label="Memuat status Google Workspace…">
            <Skeleton className="h-10 w-56 max-w-full" />
          </LoadingBlock>
        ) : query.isError ? (
          <QueryError
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={status === "connected" ? "outline" : "default"}
              onClick={handleConnect}
              aria-busy={connecting}
              disabled={connecting}
            >
              {connecting
                ? "Menghubungkan…"
                : status === "not_connected"
                  ? "Hubungkan Google Workspace"
                  : "Hubungkan ulang"}
            </Button>
            {status === "connected" ? (
              <Button
                variant="outline"
                onClick={() => test.mutate()}
                aria-busy={test.isPending}
                disabled={test.isPending}
              >
                {test.isPending ? "Menguji koneksi…" : "Tes koneksi"}
              </Button>
            ) : null}
          </div>
        )}

        {test.data ? (
          <div className="flex flex-col gap-3 text-sm">
            <section>
              <h3 className="mb-1 flex items-center gap-1.5 font-medium">
                <Mail className="size-4" /> Email Terbaru
              </h3>
              {test.data.emails.length === 0 ? (
                <p className="text-muted-foreground">Tidak ada email.</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {test.data.emails.map((email) => (
                    <li key={email.gmailId}>
                      <span className="font-medium">
                        {email.subject || "(tanpa subjek)"}
                      </span>
                      <span className="block text-muted-foreground [overflow-wrap:anywhere]">
                        {email.from && (
                          <span className="block">{email.from}</span>
                        )}
                        <span className="block">
                          {formatTanggal(toJakartaDate(email.date))}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="mb-1 flex items-center gap-1.5 font-medium">
                <Calendar className="size-4" /> Agenda 30 Hari ke Depan
              </h3>
              {test.data.events.length === 0 ? (
                <p className="text-muted-foreground">
                  Tidak ada agenda dalam 30 hari ke depan.
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {test.data.events.map((event) => (
                    <li key={event.eventId}>
                      <span className="font-medium">{event.summary}</span>
                      <span className="block text-muted-foreground">
                        {formatEventStart(event.start)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** `start` event berupa `dateTime` (ISO dengan offset) atau `date` (seharian). */
function formatEventStart(start: string): string {
  if (start.length === 10) return formatTanggal(start);
  const parsed = Date.parse(start);
  if (Number.isNaN(parsed)) return start;
  const time = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
  return `${formatTanggal(toJakartaDate(parsed))} ${time}`;
}
