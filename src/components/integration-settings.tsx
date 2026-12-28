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
  status,
  action,
  onClick,
  disabled,
}: {
  icon: typeof Mail;
  title: string;
  description: string;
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
      <h3 className="font-semibold md:self-end">{title}</h3>
      <p className="col-span-full row-start-2 text-sm text-muted-foreground [overflow-wrap:anywhere] md:col-span-1 md:col-start-2 md:self-start">
        {description}
      </p>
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
        <h2 className="font-semibold text-lg">Integrasi</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Kelola layanan yang digunakan bersama oleh semua tim.
        </p>
      </header>
      <IntegrationRow
        icon={MessagesSquare}
        title="WhatsApp"
        status={
          wa &&
          (!wa.available ? "Tidak Tersedia" : wa.live ? "WAHA" : "Impor Manual")
        }
        description="Kelola akun dan grup WhatsApp untuk Update Inbox."
        action="Kelola WhatsApp"
        onClick={() => choose("whatsapp")}
      />
      {smtp.isError ? (
        <QueryError error={smtp.error} onRetry={() => void smtp.refetch()} />
      ) : (
        <IntegrationRow
          icon={Mail}
          title="Email (SMTP)"
          status={smtp.data && <SmtpStatus config={smtp.data} />}
          description={
            smtp.isPending
              ? "Memuat pengaturan email…"
              : smtp.data.from || "Atur pengirim email untuk notifikasi RADAR."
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
          description={
            canViewProviders && provider
              ? `Provider utama RADAR AI adalah ${provider}.`
              : "Kelola pengaturan RADAR AI."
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
