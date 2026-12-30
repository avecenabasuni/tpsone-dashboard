import { useQuery } from "@tanstack/react-query";
import { Mail, MessagesSquare, Sparkles } from "lucide-react";
import { type ReactNode, useState } from "react";
import { aiProvidersQueryOptions } from "@/lib/ai-providers";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { externalToolsEnabled } from "@/lib/external-tools";
import { queryKeys } from "@/lib/query-keys";
import { QueryError } from "./query-error";
import { SmtpSettings, SmtpStatus } from "./smtp-settings";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

function IntegrationRow({
  icon: Icon,
  title,
  description,
  info,
  status,
  action,
  onClick,
  disabled,
}: {
  icon: typeof Mail;
  title: string;
  description?: string;
  info: string;
  status?: ReactNode;
  disabled?: boolean;
  action: string;
  onClick: () => void;
}) {
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto_13rem] @lg:gap-x-6">
      <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
        <Icon aria-hidden className="size-4 shrink-0 text-primary" />
        {title}
      </h3>
      <span
        className="max-w-28 text-right text-xs text-muted-foreground"
        aria-live="polite"
      >
        {status}
      </span>
      <p className="col-span-2 row-start-2 min-w-0 pl-6 text-xs text-muted-foreground [overflow-wrap:anywhere] @lg:-mt-2">
        {description || info}
      </p>
      <Button
        variant="outline"
        className="col-span-full mt-2 w-full @sm:w-52 @sm:justify-self-end @lg:col-span-1 @lg:col-start-3 @lg:row-start-1 @lg:mt-0"
        onClick={onClick}
        disabled={disabled}
      >
        {action}
      </Button>
    </section>
  );
}

export function IntegrationSettings({
  email,
  canViewAi,
  canViewProviders,
  choose,
}: {
  email: string;
  canViewAi: boolean;
  canViewProviders: boolean;
  choose: (tab: "api" | "whatsapp") => void;
}) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const smtp = useQuery({
    queryKey: queryKeys.smtp,
    queryFn: () => unwrap(api.api.automation.smtp.$get()),
    enabled: !editing,
  });
  const whatsapp = useQuery({
    enabled: externalToolsEnabled,
    queryKey: queryKeys.intelligence.whatsapp,
    queryFn: () => unwrap(api.api.intelligence.whatsapp.$get()),
  });
  const ai = useQuery({
    ...aiProvidersQueryOptions,
    enabled: externalToolsEnabled && canViewProviders,
  });
  const provider =
    ai.data?.providers.find((p) => p.priority === 1)?.name ??
    (ai.data?.builtin.configured ? "OpenRouter" : null);
  const wa = whatsapp.data;
  if (editing && smtp.data)
    return (
      <SmtpSettings
        key={`${smtp.data.source}-${smtp.data.revision}`}
        reload={() => void smtp.refetch()}
        result={notice}
        setResult={setNotice}
        config={smtp.data}
        email={email}
        back={() => {
          setNotice("");
          setEditing(false);
        }}
      />
    );
  return (
    <Card className="@container w-full min-w-0 px-(--panel-space)">
      <header className="grid gap-1">
        <h2 className="font-semibold text-lg">Integrasi</h2>
        <p className="text-xs text-muted-foreground">
          Semua tim menggunakan layanan ini bersama.
        </p>
      </header>
      <div className="grid gap-4">
        {externalToolsEnabled && (
          <IntegrationRow
            icon={MessagesSquare}
            title="WhatsApp"
            status={
              wa
                ? !wa.available
                  ? "Tidak Tersedia"
                  : wa.live
                    ? "WAHA"
                    : "Impor Manual"
                : whatsapp.isError
                  ? "Gagal memuat"
                  : "Memuat…"
            }
            info="Kelola akun dan grup WhatsApp untuk Update Inbox."
            action="Kelola WhatsApp"
            onClick={() => choose("whatsapp")}
          />
        )}
        {smtp.isError ? (
          <QueryError error={smtp.error} onRetry={() => void smtp.refetch()} />
        ) : (
          <IntegrationRow
            icon={Mail}
            title="Email (SMTP)"
            info="Atur pengirim email untuk notifikasi RADAR."
            status={smtp.data ? <SmtpStatus config={smtp.data} /> : "Memuat…"}
            description={
              smtp.data?.from
                ? `Email dikirim dari ${smtp.data.from}`
                : undefined
            }
            action="Kelola email"
            onClick={() => setEditing(true)}
            disabled={smtp.isPending}
          />
        )}
        {canViewAi && (
          <IntegrationRow
            icon={Sparkles}
            title="API & AI"
            info="Kelola pengaturan RADAR AI."
            description={
              canViewProviders && provider
                ? `Provider utama ${provider}`
                : undefined
            }
            status={
              !canViewProviders
                ? undefined
                : ai.data
                  ? provider
                    ? "Dikonfigurasi"
                    : "Belum Diatur"
                  : ai.isError
                    ? "Gagal memuat"
                    : "Memuat…"
            }
            action="Kelola API & AI"
            onClick={() => choose("api")}
          />
        )}
      </div>
    </Card>
  );
}
