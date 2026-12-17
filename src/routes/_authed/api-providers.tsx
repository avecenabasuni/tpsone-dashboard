import { AI_PROVIDER_KIND_LABELS, DEFAULT_BASE_URL } from "@shared/ai-provider";
import type { AiProviderTestResult, AiProviderView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, CircleAlert, KeyRound, Plus } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { AiProviderFormDialog } from "@/components/ai-provider-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { aiProvidersQueryOptions } from "@/lib/ai-providers";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/api-providers")({
  component: ApiProvidersPage,
});

/**
 * Menu API (khusus admin): provider AI untuk Asisten AI. Tanpa provider aktif,
 * Asisten AI memakai OpenRouter bawaan server (model dipilih di Settings > AI).
 */
function ApiProvidersPage() {
  const { me } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const query = useQuery({
    ...aiProvidersQueryOptions,
    enabled: me.permissions.manageAiProviders,
  });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AiProviderView | null>(null);
  const [deleting, setDeleting] = useState<AiProviderView | null>(null);
  const groupName = useId();

  const activate = useMutation({
    mutationFn: (providerId: string | null) =>
      unwrap(
        api.api["ai-providers"].active.$put({
          json: { provider_id: providerId },
        }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.aiProviders, data);
      const active = data.providers.find((p) => p.id === data.active_id);
      toast.success(
        active
          ? `Asisten AI sekarang memakai ${active.name}.`
          : "Asisten AI kembali memakai OpenRouter bawaan.",
      );
    },
    onError: toastApiError,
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

  if (!me.permissions.manageAiProviders) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader eyebrow="Administrasi" title="API" />
        <p className="text-muted-foreground text-sm">
          Halaman ini khusus admin.
        </p>
      </div>
    );
  }

  const data = query.data;
  const activeId = data?.active_id ?? null;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Administrasi"
        title="API"
        description="Provider AI untuk Asisten AI: OpenAI-compatible atau Anthropic. Hanya admin yang bisa melihat dan mengubah halaman ini."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus />
            Tambah provider
          </Button>
        }
      />

      {query.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : data ? (
        <fieldset
          className="flex flex-col gap-3"
          disabled={activate.isPending}
          aria-describedby={`${groupName}-help`}
        >
          <legend className="font-medium">Provider yang dipakai</legend>
          <p id={`${groupName}-help`} className="text-muted-foreground text-sm">
            Satu provider aktif untuk semua pengguna. Perubahan berlaku untuk
            pesan berikutnya.
          </p>
          <ProviderOption
            name={groupName}
            checked={activeId === null}
            onSelect={() => activate.mutate(null)}
            title="OpenRouter (bawaan server)"
            subtitle={
              data.builtin.configured
                ? `Model ${data.builtin.model} (diatur di Settings > AI)`
                : "Model belum dipilih di Settings > AI"
            }
          />
          {data.providers.length === 0 ? (
            <Card>
              <CardContent>
                <EmptyState
                  title="Belum ada provider lain"
                  description="Tambahkan provider OpenAI-compatible atau Anthropic dengan API key milik organisasi."
                />
              </CardContent>
            </Card>
          ) : (
            data.providers.map((provider) => (
              <ProviderCard
                key={provider.id}
                name={groupName}
                provider={provider}
                checked={activeId === provider.id}
                onSelect={() => activate.mutate(provider.id)}
                onEdit={() => {
                  setEditing(provider);
                  setFormOpen(true);
                }}
                onDelete={() => setDeleting(provider)}
              />
            ))
          )}
        </fieldset>
      ) : null}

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
          deleting?.id === activeId
            ? "Provider ini sedang dipakai. Setelah dihapus, Asisten AI kembali memakai OpenRouter bawaan. API key-nya ikut dihapus."
            : "Provider dan API key-nya dihapus dari server."
        }
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting);
        }}
      />
    </div>
  );
}

function ProviderOption({
  name,
  checked,
  onSelect,
  title,
  subtitle,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  subtitle: string;
}) {
  const id = useId();
  return (
    <Card className={cn(checked && "ring-2 ring-brand")}>
      <CardContent className="flex items-start gap-3">
        <input
          id={id}
          type="radio"
          name={name}
          checked={checked}
          onChange={onSelect}
          className="mt-1 size-4 accent-[var(--brand)]"
        />
        <label htmlFor={id} className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{title}</span>
          <span className="text-muted-foreground text-sm">{subtitle}</span>
        </label>
      </CardContent>
    </Card>
  );
}

function ProviderCard({
  name,
  provider,
  checked,
  onSelect,
  onEdit,
  onDelete,
}: {
  name: string;
  provider: AiProviderView;
  checked: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const id = useId();
  const [result, setResult] = useState<AiProviderTestResult | null>(null);
  const test = useMutation({
    mutationFn: () =>
      unwrap(
        api.api["ai-providers"][":id"].test.$post({
          param: { id: provider.id },
        }),
      ),
    onSuccess: setResult,
    onError: toastApiError,
  });
  const baseUrl = provider.base_url ?? DEFAULT_BASE_URL[provider.kind] ?? "—";

  return (
    <Card className={cn(checked && "ring-2 ring-brand")}>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <input
              id={id}
              type="radio"
              name={name}
              checked={checked}
              onChange={onSelect}
              className="mt-1 size-4 accent-[var(--brand)]"
            />
            <label htmlFor={id} className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {provider.name}
                <Badge variant="outline">
                  {AI_PROVIDER_KIND_LABELS[provider.kind]}
                </Badge>
              </span>
              <span className="break-all text-muted-foreground text-sm">
                {baseUrl}
              </span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2 pl-7 sm:pl-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-border"
              disabled={test.isPending}
              onClick={() => test.mutate()}
            >
              {test.isPending ? "Mengetes..." : "Tes koneksi"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-border"
              onClick={onEdit}
            >
              Ubah
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={onDelete}
            >
              Hapus
            </Button>
          </div>
        </div>
        <dl className="grid gap-x-6 gap-y-2 pl-7 text-sm sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">Model</dt>
            <dd className="break-all">{provider.model}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">API key</dt>
            <dd className="flex items-center gap-1.5 tabular-nums">
              <KeyRound
                className="size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              Tersimpan {provider.api_key_hint}
            </dd>
          </div>
        </dl>
        {result ? (
          <div
            role="status"
            className={cn(
              "ml-7 flex items-start gap-2 rounded-xl px-3 py-2 text-sm",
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
            <span>{result.message}</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
