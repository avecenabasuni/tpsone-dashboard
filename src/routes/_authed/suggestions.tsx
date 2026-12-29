// Halaman Saran (Task 13.6). Hanya admin: daftar saran dari semua pengguna,
// filter status, dan perubahan status per saran. API tetap menegakkan izin.
import { CHANGELOG_VERSIONS } from "@shared/changelog";
import {
  SUGGESTION_STATUS_LABELS,
  type SuggestionStatus,
} from "@shared/schemas/suggestion";
import { SUGGESTION_STATUSES } from "@shared/suggestion-status";
import type { SuggestionView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { suggestionsQueryOptions } from "@/lib/suggestions";

const ALL = "all";

const searchSchema = z.object({
  status: z.enum(SUGGESTION_STATUSES).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/suggestions")({
  validateSearch: searchSchema,
  beforeLoad: ({ context, preload }) => {
    if (!context.me.permissions.manageSuggestions) {
      if (!preload)
        toast.error("Bagian ini tidak tersedia untuk akun atau tim Anda.");
      throw redirect({ to: "/", replace: true });
    }
  },
  component: SuggestionsPage,
});

const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

function SuggestionsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [limit, setLimit] = useState(15);
  const list = useQuery(suggestionsQueryOptions(search.status));

  return (
    <div className="page-stack">
      <PageHeader title="Kelola Saran" />

      <div className="flex max-w-xs flex-col gap-1">
        <span className="text-muted-foreground text-xs">Status</span>
        <Select
          value={search.status ?? ALL}
          onValueChange={(value) =>
            navigate({
              search: {
                status: value === ALL ? undefined : (value as SuggestionStatus),
              },
            })
          }
        >
          <SelectTrigger aria-label="Filter Status" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua status</SelectItem>
            {SUGGESTION_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {SUGGESTION_STATUS_LABELS[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {list.isPending ? (
        <LoadingBlock label="Memuat saran…" className="gap-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </LoadingBlock>
      ) : list.isError && !list.data ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState
          action={
            search.status && (
              <Button
                variant="outline"
                onClick={() => void navigate({ search: {} })}
              >
                Tampilkan semua saran
              </Button>
            )
          }
          description={
            search.status
              ? "Pilih status lain untuk melihat saran."
              : "Saran yang dikirim lewat menu Kirim saran akan muncul di sini."
          }
          title={
            search.status
              ? "Tidak ada saran dengan status ini."
              : "Belum ada saran."
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {list.data.slice(0, limit).map((suggestion) => (
            <SuggestionCard key={suggestion.id} suggestion={suggestion} />
          ))}
          {list.data.length > limit && (
            <Button variant="outline" onClick={() => setLimit((n) => n + 15)}>
              Tampilkan lebih banyak
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function SuggestionCard({ suggestion }: { suggestion: SuggestionView }) {
  const queryClient = useQueryClient();
  const multiTenant = useMultiTenant();
  const [pickingVersion, setPickingVersion] = useState(false);
  // Versi terpilih selalu controlled; "" berarti belum dipilih (placeholder).
  const [version, setVersion] = useState<string>(
    suggestion.implemented_version ?? "",
  );
  useEffect(() => {
    setVersion(suggestion.implemented_version ?? "");
  }, [suggestion.implemented_version]);
  const update = useMutation({
    mutationFn: (json: {
      status: SuggestionStatus;
      implemented_version?: string;
    }) =>
      unwrap(
        api.api.suggestions[":id"].$patch({
          param: { id: suggestion.id },
          json,
        }),
      ),
    onSuccess: async (updated) => {
      setPickingVersion(false);
      toast.success(
        `Status diubah menjadi ${SUGGESTION_STATUS_LABELS[updated.status]}.`,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.suggestions.all,
      });
    },
    onError: (error) => {
      setVersion(suggestion.implemented_version ?? "");
      toastApiError(error);
    },
  });

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="break-words text-base">
            {suggestion.title}
          </CardTitle>
          <p className="text-muted-foreground text-xs">
            <span className="block font-medium [overflow-wrap:anywhere]">
              {suggestion.author.full_name}
            </span>
            <time>
              {dateTimeFormat.format(new Date(suggestion.created_at))}
            </time>
            {multiTenant && suggestion.sender_tenants.length > 0 ? (
              <span className="block">
                Tim pengirim:{" "}
                {suggestion.sender_tenants.map((t) => t.name).join(", ")}
              </span>
            ) : null}
            {suggestion.implemented_version ? (
              <span className="block">
                Diterapkan di v{suggestion.implemented_version}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={pickingVersion ? "implemented" : suggestion.status}
            disabled={update.isPending}
            onValueChange={(value) => {
              if (value === "implemented") {
                setPickingVersion(true);
                return;
              }
              setPickingVersion(false);
              // Batal memilih Diterapkan: status tidak berubah, tanpa request.
              if (value === suggestion.status) return;
              update.mutate({ status: value as SuggestionStatus });
            }}
          >
            <SelectTrigger
              aria-label={`Ubah status saran ${suggestion.title}`}
              className="w-36"
              size="sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUGGESTION_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {SUGGESTION_STATUS_LABELS[status]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {pickingVersion || suggestion.status === "implemented" ? (
            <Select
              value={version}
              disabled={update.isPending}
              onValueChange={(next) => {
                setVersion(next);
                update.mutate({
                  status: "implemented",
                  implemented_version: next,
                });
              }}
            >
              <SelectTrigger
                aria-label={`Versi diterapkan untuk ${suggestion.title}`}
                className="w-28"
                size="sm"
              >
                <SelectValue placeholder="Pilih versi" />
              </SelectTrigger>
              <SelectContent>
                {CHANGELOG_VERSIONS.map((version) => (
                  <SelectItem key={version} value={version}>
                    v{version}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        <p className="whitespace-pre-wrap break-words text-sm">
          {suggestion.body}
        </p>
      </CardContent>
    </Card>
  );
}
