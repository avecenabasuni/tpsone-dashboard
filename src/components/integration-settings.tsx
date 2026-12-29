import { InfoHint } from "@/components/info-hint";
import { useQuery } from "@tanstack/react-query";
import { Mail, MessagesSquare, Sparkles } from "lucide-react";
import { type ReactNode, useState } from "react";
import { aiProvidersQueryOptions } from "@/lib/ai-providers";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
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
    <section className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-3 border-t py-5 first-of-type:border-0 first-of-type:pt-0 last:pb-0 lg:first-of-type:border-t lg:first-of-type:pt-5 md:gap-y-1 md:grid-cols-[auto_1fr_auto_auto] md:gap-x-4">
      <span className="text-primary md:row-span-2 md:grid md:size-11 md:place-items-center md:rounded-xl md:bg-primary/10">
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="flex min-w-0 items-center gap-1">
        <h3 className="font-semibold">{title}</h3>
        <InfoHint label={`Tentang ${title}`}>{info}</InfoHint>
      </div>
      {description && (
        <p className="col-span-full row-start-2 text-sm text-muted-foreground [overflow-wrap:anywhere] md:col-span-1 md:col-start-2">
          {description}
        </p>
      )}
      <span className="col-start-3 row-start-1 text-xs text-muted-foreground md:row-span-2">
        {status}
      </span>
      <Button
        variant="outline"
        className="col-span-full justify-self-start text-primary md:col-span-1 md:col-start-4 md:row-span-2 md:row-start-1 md:w-44"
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
    queryKey: queryKeys.intelligence.whatsapp,
    queryFn: () => unwrap(api.api.intelligence.whatsapp.$get()),
  });
  const ai = useQuery({
    ...aiProvidersQueryOptions,
    enabled: canViewProviders,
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
    <Card className="gap-0 px-(--panel-space)">
      <header className="hidden pb-5 lg:block">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="font-semibold text-lg">Integrasi</h2>
          <InfoHint label="Tentang Integrasi">
            Semua tim menggunakan layanan ini bersama.
          </InfoHint>
        </div>
      </header>
      <IntegrationRow
        icon={MessagesSquare}
        title="WhatsApp"
        status={
          wa &&
          (!wa.available ? "Tidak Tersedia" : wa.live ? "WAHA" : "Impor Manual")
        }
        info="Kelola akun dan grup WhatsApp untuk Update Inbox."
        action="Kelola WhatsApp"
        onClick={() => choose("whatsapp")}
      />
      {smtp.isError ? (
        <QueryError error={smtp.error} onRetry={() => void smtp.refetch()} />
      ) : (
        <IntegrationRow
          icon={Mail}
          title="Email (SMTP)"
          info="Atur pengirim email untuk notifikasi RADAR."
          status={smtp.data && <SmtpStatus config={smtp.data} />}
          description={
            smtp.isPending
              ? "Memuat pengaturan email…"
              : smtp.data.from || undefined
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
            ai.data && canViewProviders
              ? provider
                ? "Dikonfigurasi"
                : "Belum Diatur"
              : undefined
          }
          action="Kelola API & AI"
          onClick={() => choose("api")}
        />
      )}
    </Card>
  );
}
