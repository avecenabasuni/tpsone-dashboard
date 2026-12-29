import { InfoHint } from "@/components/info-hint";
// Settings > API (khusus admin): provider AI dan urutan failover. Asisten
// mencoba provider aktif dari atas ke bawah; bila satu gagal (error, timeout,
// key salah) sebelum menjawab, provider berikutnya dipakai. OpenRouter bawaan
// bisa jadi cadangan terakhir. Server tetap menegakkan izin admin.
import { AI_PROVIDER_KIND_LABELS, DEFAULT_BASE_URL } from "@shared/ai-provider";
import { MAX_PROVIDER_CHAIN } from "@shared/schemas/ai-provider";
import type { AiProvidersResponse, AiProviderView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CircleAlert,
  KeyRound,
  Loader2,
  Pencil,
  PlugZap,
  Plus,
  Trash2,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { AiProviderFormDialog } from "@/components/ai-provider-form";
import { ConfirmDialog } from "@/components/confirm-dialog";

import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";

import { Card, CardContent } from "@/components/ui/card";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { aiProvidersQueryOptions } from "@/lib/ai-providers";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

type Chain = { order: string[]; builtin_fallback: boolean };

function chainOf(data: AiProvidersResponse): Chain {
  return {
    order: data.providers
      .filter((p) => p.priority !== null)
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
      .map((p) => p.id),
    builtin_fallback: data.builtin.fallback,
  };
}

export function AiProvidersPanel() {
  const queryClient = useQueryClient();
  const query = useQuery(aiProvidersQueryOptions);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AiProviderView | null>(null);
  const [deleting, setDeleting] = useState<AiProviderView | null>(null);
  // Diumumkan ke pembaca layar setelah urutan tersimpan.
  const [announcement, setAnnouncement] = useState("");
  // Kontrol tetap aktif selama menyimpan (fokus keyboard tidak hilang); klik
  // berikutnya diabaikan sampai simpanan sebelumnya selesai.
  const pending = useRef(false);

  const saveChain = useMutation({
    mutationFn: (input: { chain: Chain; message: string }) =>
      unwrap(api.api["ai-providers"].chain.$put({ json: input.chain })),
    onSuccess: (data, input) => {
      queryClient.setQueryData(queryKeys.aiProviders, data);
      setAnnouncement(input.message);
    },
    onError: toastApiError,
    onSettled: () => {
      pending.current = false;
    },
  });

  const remove = useMutation({
    mutationFn: (provider: AiProviderView) =>
      unwrap(
        api.api["ai-providers"][":id"].$delete({ param: { id: provider.id } }),
      ),
    onSuccess: async (_data, provider) => {
      toast.success(`Provider ${provider.name} dihapus.`);
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.aiProviders });
    },
    onError: (error) => {
      setDeleting(null);
      toastApiError(error);
    },
  });

  const data = query.data;
  const chain = data ? chainOf(data) : null;
  const active = data
    ? chain?.order
        .map((id) => data.providers.find((p) => p.id === id))
        .filter((p): p is AiProviderView => p !== undefined)
    : [];
  const inactive = data?.providers.filter((p) => p.priority === null) ?? [];

  function update(next: Partial<Chain>, message: string) {
    if (!chain || pending.current) return;
    pending.current = true;
    saveChain.mutate({ chain: { ...chain, ...next }, message });
  }
  function move(provider: AiProviderView, delta: -1 | 1) {
    if (!chain) return;
    const order = [...chain.order];
    const index = order.indexOf(provider.id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target] as string, provider.id];
    update({ order }, `${provider.name} dipindah ke urutan ${target + 1}.`);
  }
  const chainFull = (chain?.order.length ?? 0) >= MAX_PROVIDER_CHAIN;

  return (
    <section className="flex flex-col gap-4" aria-labelledby="ai-providers-h">
      <div className="flex items-start justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <div className="flex min-w-0 items-center gap-1">
            <h2 id="ai-providers-h" className="font-medium text-lg">
                      Urutan Provider AI
                    </h2>
            <InfoHint label="Tentang Urutan Provider AI">
              Jika satu provider gagal, RADAR mencoba provider berikutnya.
            </InfoHint>
          </div>
        </div>
        <IconAction
          label="Tambah provider"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus />
        </IconAction>
      </div>

      {query.isPending ? (
        <LoadingBlock label="Memuat penyedia AI…" className="gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </LoadingBlock>
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : data && chain ? (
        <fieldset
          className="flex flex-col gap-3"
          aria-busy={saveChain.isPending || undefined}
        >
          <legend className="sr-only">Urutan Failover</legend>
          {active && active.length > 0 ? (
            <ol className="flex flex-col gap-3">
              {active.map((provider, index) => (
                <li key={`${provider.id}:${provider.updated_at}`}>
                  <ProviderCard
                    provider={provider}
                    position={index + 1}
                    isFirst={index === 0}
                    isLast={index === active.length - 1}
                    onMove={(delta) => move(provider, delta)}
                    onToggle={(enabled) =>
                      enabled
                        ? undefined
                        : update(
                            {
                              order: chain.order.filter(
                                (id) => id !== provider.id,
                              ),
                            },
                            `${provider.name} dinonaktifkan.`,
                          )
                    }
                    onEdit={() => {
                      setEditing(provider);
                      setFormOpen(true);
                    }}
                    onDelete={() => setDeleting(provider)}
                  />
                </li>
              ))}
            </ol>
          ) : null}

          <BuiltinCard
            configured={data.builtin.configured}
            model={data.builtin.model}
            fallback={chain.builtin_fallback}
            primary={chain.order.length === 0}
            onToggle={(builtin_fallback) =>
              update(
                { builtin_fallback },
                builtin_fallback
                  ? "OpenRouter bawaan dipakai sebagai cadangan terakhir."
                  : "OpenRouter bawaan tidak dipakai sebagai cadangan.",
              )
            }
          />

          {inactive.length > 0 ? (
            <div className="mt-2 flex flex-col gap-3">
              <h3 className="font-medium text-muted-foreground text-sm">
                Nonaktif
              </h3>
              {inactive.map((provider) => (
                <ProviderCard
                  key={`${provider.id}:${provider.updated_at}`}
                  provider={provider}
                  position={null}
                  enableBlocked={chainFull}
                  onToggle={(enabled) =>
                    enabled
                      ? update(
                          { order: [...chain.order, provider.id] },
                          `${provider.name} diaktifkan di urutan ${chain.order.length + 1}.`,
                        )
                      : undefined
                  }
                  onEdit={() => {
                    setEditing(provider);
                    setFormOpen(true);
                  }}
                  onDelete={() => setDeleting(provider)}
                />
              ))}
            </div>
          ) : null}
        </fieldset>
      ) : null}

      <p role="status" className="sr-only">
        {announcement}
      </p>
      <AiProviderFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        provider={editing}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setDeleting(null);
        }}
        title={`Hapus provider ${deleting?.name ?? ""}?`}
        description={
          deleting?.priority !== null && deleting?.priority !== undefined
            ? "Provider ini ada di urutan failover dan akan dikeluarkan. API key-nya ikut dihapus."
            : "Provider dan API key-nya dihapus dari server."
        }
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting);
        }}
      />
    </section>
  );
}

function BuiltinCard({
  configured,
  model,
  fallback,
  primary,
  onToggle,
}: {
  configured: boolean;
  model: string | null;
  fallback: boolean;
  primary: boolean;
  onToggle: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <Card>
      <CardContent className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            OpenRouter (bawaan server)
            {primary ? <Badge variant="outline">Utama</Badge> : null}
          </span>
          <span className="text-muted-foreground text-sm">
            {configured
              ? `Model ${model}`
              : "Belum siap. Pilih model di pengaturan OpenRouter."}
          </span>
        </div>
        {!primary && (
          <div className="flex items-center gap-2">
            <label htmlFor={id} className="text-sm">
              Cadangan terakhir
            </label>
            <Switch id={id} checked={fallback} onCheckedChange={onToggle} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ProviderCard({
  provider,
  position,
  isFirst = false,
  isLast = false,
  enableBlocked = false,
  onMove,
  onToggle,
  onEdit,
  onDelete,
}: {
  provider: AiProviderView;
  /** Urutan sudah penuh: provider nonaktif tidak bisa diaktifkan. */
  enableBlocked?: boolean;
  /** Urutan failover (1 = utama), atau null bila nonaktif. */
  position: number | null;
  isFirst?: boolean;
  isLast?: boolean;
  onMove?: (delta: -1 | 1) => void;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const switchId = useId();
  const test = useMutation({
    mutationFn: () =>
      unwrap(
        api.api["ai-providers"][":id"].test.$post({
          param: { id: provider.id },
        }),
      ),
  });
  const result = test.isError
    ? {
        ok: false,
        message:
          "Tes koneksi gagal. Periksa koneksi jaringan dan pengaturan provider, lalu coba lagi.",
      }
    : test.data;
  const baseUrl = provider.base_url ?? DEFAULT_BASE_URL[provider.kind] ?? "—";
  const enabled = position !== null;

  return (
    <Card className={cn(position === 1 && "ring-2 ring-brand")}>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {enabled ? (
              <span
                className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-raised font-medium text-sm tabular-nums"
                aria-hidden="true"
              >
                {position}
              </span>
            ) : null}
            <div className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {provider.name}
                <Badge variant="outline">
                  {AI_PROVIDER_KIND_LABELS[provider.kind]}
                </Badge>
                {position === 1 ? <Badge>Utama</Badge> : null}
                {position !== null && position > 1 ? (
                  <Badge variant="outline">Cadangan</Badge>
                ) : null}
              </span>
              <span className="break-all text-muted-foreground text-sm">
                {baseUrl}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onMove ? (
              <>
                <IconAction
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  className="border-border"
                  label={`Naikkan ${provider.name}`}
                  disabled={isFirst}
                  onClick={() => onMove(-1)}
                >
                  <ArrowUp />
                </IconAction>
                <IconAction
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  className="border-border"
                  label={`Turunkan ${provider.name}`}
                  disabled={isLast}
                  onClick={() => onMove(1)}
                >
                  <ArrowDown />
                </IconAction>
              </>
            ) : null}
            <div className="flex items-center gap-2 pl-1">
              <label htmlFor={switchId} className="text-sm">
                Aktif
              </label>
              <Switch
                id={switchId}
                checked={enabled}
                disabled={!enabled && enableBlocked}
                aria-label={`${enabled ? "Nonaktifkan" : "Aktifkan"} ${provider.name}`}
                onCheckedChange={onToggle}
              />
            </div>
          </div>
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">Model</dt>
            <dd className="break-all">{provider.model}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">API Key</dt>
            <dd className="flex items-center gap-1.5 tabular-nums">
              <KeyRound
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              Tersimpan {provider.api_key_hint}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <IconAction
            label="Tes koneksi"
            variant="outline"
            disabled={test.isPending}
            onClick={() => test.mutate()}
          >
            {test.isPending ? (
              <Loader2 className="motion-safe:animate-spin" />
            ) : (
              <PlugZap />
            )}
          </IconAction>
          <IconAction label="Ubah" variant="outline" onClick={onEdit}>
            <Pencil />
          </IconAction>
          <IconAction
            label="Hapus"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 />
          </IconAction>
        </div>
        {test.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            Menguji koneksi ke {provider.name}…
          </p>
        )}
        {result ? (
          <div
            role="status"
            className={cn(
              "flex items-start gap-2 rounded-xl px-3 py-2 text-sm",
              result.ok ? "bg-positive/10" : "bg-destructive/10",
            )}
          >
            {result.ok ? (
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-positive"
                aria-hidden="true"
              />
            ) : (
              <CircleAlert
                className="mt-0.5 size-4 shrink-0 text-destructive"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p>{result.message}</p>
              {!result.ok && (
                <button
                  type="button"
                  onClick={() => test.mutate()}
                  className="control-focus min-h-10 font-semibold text-primary hover:underline"
                >
                  Coba lagi
                </button>
              )}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
