import { todayJakarta } from "@shared/dates";
import { formatDealValue, formatTanggal } from "@shared/format";
import { LINK_REQUIRED } from "@shared/schemas/project";
import { stageOf } from "@shared/stages";
import type {
  ProjectDetailView,
  ProjectSuggestions,
  RenewalDraft,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, ChevronDown, Undo2, X } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { TargetClose } from "@/components/target-close";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { ApiError, toastApiError, unwrap } from "@/lib/api-error";
import { PROJECT_LABELS } from "@/lib/project-labels";
import { projectSuggestionsQueryOptions, renewalBody } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";

type Suggestion = ProjectSuggestions["items"][number];
type Kind = Suggestion["kind"];

/** Saran untuk deal ini. Tidak ada yang berubah sebelum tombolnya ditekan. */
export function DealSuggestions({
  project,
  onOpen,
  onEditRenewal,
}: {
  project: ProjectDetailView;
  onOpen?: (id: string) => void;
  onEditRenewal: (draft: RenewalDraft) => void;
}) {
  const query = useQuery(projectSuggestionsQueryOptions(project.id));
  const decide = useDecide(project.id);
  // Tombol batal ada di panel, bukan di toast: toast tidak terjangkau selama panel terbuka.
  const rejected = decide.variables?.dismissed ? decide.variables.kind : null;
  if (query.isPending) return null;
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const { items, draft, renews, renewed_by } = query.data;
  const undo =
    decide.isSuccess && !items.some((item) => item.kind === rejected)
      ? rejected
      : null;
  if (items.length === 0 && !renews && !renewed_by && !undo) return null;
  return (
    <section aria-label="Saran untuk Deal Ini" className="flex flex-col gap-3">
      {items.map((item) =>
        item.kind === "renewal" ? (
          <RenewalCard
            key={item.kind}
            licenseEnd={item.due}
            draft={draft}
            decide={decide}
            onEdit={onEditRenewal}
          />
        ) : (
          <StageCard
            key={item.kind}
            project={project}
            suggestion={item}
            decide={decide}
          />
        ),
      )}
      {undo ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl bg-raised px-4 py-2 text-sm"
        >
          Saran ditolak.
          <IconAction
            label="Urungkan"
            variant="ghost"
            onClick={() => decide.mutate({ kind: undo, dismissed: false })}
          >
            <Undo2 />
          </IconAction>
        </div>
      ) : null}
      {renews ? (
        <ChainLink onOpen={() => onOpen?.(renews.id)}>
          Melanjutkan deal sebelumnya
          {renews.license_end
            ? `, lisensi sampai ${formatTanggal(renews.license_end)}`
            : ""}
        </ChainLink>
      ) : null}
      {renewed_by ? (
        <ChainLink onOpen={() => onOpen?.(renewed_by.id)}>
          Renewal deal ini sudah dibuat
        </ChainLink>
      ) : null}
    </section>
  );
}

function ChainLink({
  onOpen,
  children,
}: {
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto justify-start whitespace-normal p-0 text-left"
      onClick={onOpen}
    >
      {children}
      <ArrowRight />
    </Button>
  );
}

function SuggestionCard({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <article className="flex flex-col gap-3 text-sm">
      <h3 className="font-medium">{title}</h3>
      {children}
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </article>
  );
}

function useDecide(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, dismissed }: { kind: Kind; dismissed: boolean }) =>
      unwrap(
        api.api.projects[":id"].suggestions[":kind"].$put({
          param: { id: projectId, kind },
          json: { dismissed },
        }),
      ),
    onSuccess: async (data) => {
      queryClient.setQueryData(queryKeys.projects.suggestions(projectId), data);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.all,
      });
    },
    onError: toastApiError,
  });
}
type Decide = ReturnType<typeof useDecide>;

function RenewalCard({
  licenseEnd,
  draft,
  decide,
  onEdit,
}: {
  licenseEnd: string;
  draft: RenewalDraft | null;
  decide: Decide;
  onEdit: (draft: RenewalDraft) => void;
}) {
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (renewal: RenewalDraft) =>
      unwrap(api.api.projects.$post({ json: renewalBody(renewal) })),
    onSuccess: async (saved) => {
      toast.success(`Renewal ${saved.customer.name} dibuat.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.notifications.all,
        }),
      ]);
    },
    onError: (error, renewal) => {
      // Tim lain punya deal yang sama: pilihannya ada di form.
      if (error instanceof ApiError && error.fields?.link === LINK_REQUIRED) {
        onEdit(renewal);
        return;
      }
      toastApiError(error);
    },
  });
  const complete =
    draft !== null && draft.products.length > 0 && draft.sales_person !== null;
  const busy = create.isPending || decide.isPending;
  return (
    <SuggestionCard
      title={`Lisensi ${licenseEnd < todayJakarta() ? "berakhir" : "akan berakhir"} ${formatTanggal(licenseEnd)}`}
      actions={
        draft ? (
          <>
            <Button
              disabled={busy}
              onClick={() => (complete ? create.mutate(draft) : onEdit(draft))}
            >
              {create.isPending
                ? "Membuat renewal…"
                : complete
                  ? "Buat renewal"
                  : "Lengkapi renewal"}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  disabled={busy}
                  aria-label="Opsi Renewal"
                >
                  Opsi Renewal <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {complete ? (
                  <DropdownMenuItem onSelect={() => onEdit(draft)}>
                    Ubah renewal
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  onSelect={() =>
                    decide.mutate({ kind: "renewal", dismissed: true })
                  }
                >
                  Abaikan saran renewal
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : null
      }
    >
      {draft ? (
        <Disclosure label="Rincian Renewal">
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
            <Detail label="Produk">
              {draft.products.map((product) => product.name).join(", ") ||
                "Belum ada produk aktif"}
            </Detail>
            <Detail label="Nilai (dari deal ini)">
              {formatDealValue(draft.deal_value, draft.deal_currency)}
            </Detail>
            {draft.distributor ? (
              <Detail label="Distributor">{draft.distributor}</Detail>
            ) : null}
            <Detail label={PROJECT_LABELS.target_close_month}>
              <TargetClose value={draft.target_close_month} />
            </Detail>
            <Detail label="Masuk ke">
              {draft.owner.short_name} ({draft.tenant.name})
            </Detail>
          </dl>
        </Disclosure>
      ) : (
        <p className="text-muted-foreground">
          Pemilik deal ini atau atasannya bisa membuat renewal dari sini.
        </p>
      )}
    </SuggestionCard>
  );
}

function StageCard({
  project,
  suggestion,
  decide,
}: {
  project: ProjectDetailView;
  suggestion: Extract<Suggestion, { kind: "next_stage" }>;
  decide: Decide;
}) {
  const queryClient = useQueryClient();
  const label = stageOf(suggestion.state).label;
  const record = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.projects[":id"].stages.$post({
          param: { id: project.id },
          json: { stage: suggestion.state },
        }),
      ),
    onSuccess: async () => {
      toast.success(`Stage ${label} dicatat.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.notifications.all,
        }),
      ]);
    },
    onError: toastApiError,
  });
  const busy = record.isPending || decide.isPending;
  return (
    <SuggestionCard
      title={`Lanjut ke stage ${label}?`}
      actions={
        project.can_edit ? (
          <>
            <IconAction
              label={`Catat ${label} hari ini`}
              disabled={busy}
              onClick={() => record.mutate()}
            >
              <Check />
            </IconAction>
            <IconAction
              label="Tidak perlu"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                decide.mutate({ kind: "next_stage", dismissed: true })
              }
            >
              <X />
            </IconAction>
          </>
        ) : null
      }
    >
      <p className="text-muted-foreground">
        {suggestion.state === "poc"
          ? `POC dimulai${suggestion.due ? ` ${formatTanggal(suggestion.due)}` : ""}, tetapi stage POC belum dicatat.`
          : "Hasil POC deal ini Success."}
      </p>
    </SuggestionCard>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}
