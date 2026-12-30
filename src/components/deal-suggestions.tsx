import { todayJakarta } from "@shared/dates";
import { targetCloseQuarter } from "@shared/deal-fields";
import { formatDealValue, formatTanggal } from "@shared/format";
import { LINK_REQUIRED } from "@shared/schemas/project";
import { stageOf } from "@shared/stages";
import type {
  ProjectDetailView,
  ProjectSuggestions,
  RenewalDraft,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  ChevronDown,
  RefreshCw,
  Undo2,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
import { ProfileName } from "@/components/member-profile";
import {
  PanelField,
  PanelPerson,
  panelFieldGrid,
} from "@/components/panel-patterns";
import { ProductLogo } from "@/components/product-logo";
import { QueryError } from "@/components/query-error";
import { SalesProfile } from "@/components/sales-profile";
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
import { PROJECT_LABELS, SALES_PIC_LABEL } from "@/lib/project-labels";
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
          Saran diabaikan.
          <IconAction
            label="Urungkan"
            variant="ghost"
            onClick={() => decide.mutate({ kind: undo, dismissed: false })}
          >
            <Undo2 />
          </IconAction>
        </div>
      ) : null}
      {renews && (
        <ChainLink id={renews.id} onOpen={onOpen}>
          Deal Sebelumnya
          {renews.license_end && (
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Lisensi berakhir {formatTanggal(renews.license_end)}
            </span>
          )}
        </ChainLink>
      )}
      {renewed_by && (
        <ChainLink id={renewed_by.id} onOpen={onOpen}>
          Deal Renewal
        </ChainLink>
      )}
    </section>
  );
}

function ChainLink({
  id,
  onOpen,
  children,
}: {
  id: string;
  onOpen?: (id: string) => void;
  children: ReactNode;
}) {
  const className =
    "radar-action-row -mx-2 flex items-center justify-between gap-3 px-2 py-2 text-left text-sm font-semibold";
  const content = (
    <>
      <span className="min-w-0">{children}</span>
      <ArrowRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </>
  );
  return onOpen ? (
    <button type="button" className={className} onClick={() => onOpen(id)}>
      {content}
    </button>
  ) : (
    <Link className={className} to="/funnel" search={{ project: id }}>
      {content}
    </Link>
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
    <article className="flex flex-col gap-2 text-sm">
      <h3 className="text-base font-semibold leading-snug">{title}</h3>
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
      title={
        licenseEnd === todayJakarta()
          ? "Lisensi berakhir hari ini"
          : `Lisensi ${licenseEnd < todayJakarta() ? "sudah berakhir" : "akan berakhir"} pada ${formatTanggal(licenseEnd)}`
      }
      actions={
        draft ? (
          <fieldset
            aria-label="Tindakan renewal"
            className="isolate inline-flex"
          >
            <Button
              variant="outline"
              size="sm"
              className="relative rounded-r-none hover:z-10 focus-visible:z-10"
              disabled={busy}
              onClick={() => (complete ? create.mutate(draft) : onEdit(draft))}
            >
              <RefreshCw aria-hidden />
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
                  size="icon-sm"
                  className="relative -ml-px rounded-l-none focus-visible:z-10 data-[state=open]:bg-control-hover"
                  disabled={busy}
                  aria-label="Opsi renewal"
                  title="Opsi renewal"
                >
                  <ChevronDown aria-hidden />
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
          </fieldset>
        ) : null
      }
    >
      {draft ? (
        <Disclosure label="Rincian Renewal">
          <div className="mt-2 space-y-4 pb-2 [overflow-wrap:anywhere]">
            <dl className={panelFieldGrid}>
              <PanelField label="Nilai Deal Asal">
                {formatDealValue(draft.deal_value, draft.deal_currency)}
              </PanelField>
              <PanelField label={PROJECT_LABELS.target_close_month}>
                <Link
                  to="/funnel"
                  search={{
                    target_quarter:
                      targetCloseQuarter(draft.target_close_month) ?? undefined,
                  }}
                  className="panel-data-link"
                  title="Lihat deal pada kuartal ini"
                >
                  <TargetClose value={draft.target_close_month} />
                </Link>
              </PanelField>
              {draft.distributor && (
                <PanelField label="Distributor">{draft.distributor}</PanelField>
              )}
            </dl>
            <section>
              <h4 className="mb-2 text-base font-semibold leading-snug">
                Produk
              </h4>
              {draft.products.length ? (
                <ul className="space-y-1">
                  {draft.products.map((product) => (
                    <li key={product.id}>
                      <Link
                        to="/funnel"
                        search={{ product: product.id }}
                        className="radar-action-row -mx-2 flex items-center gap-2 px-2 py-1.5"
                        title="Lihat produk di Funnel"
                      >
                        <ProductLogo name={product.name} />
                        <span className="min-w-0 flex-1 font-medium">
                          {product.name}
                        </span>
                        <ArrowRight
                          aria-hidden
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Belum ada produk aktif.</p>
              )}
            </section>
            <div className="space-y-1">
              <PanelPerson
                roleLabel="Pemilik Deal"
                name={draft.owner.full_name}
                team={draft.tenant.name}
                nameContent={<ProfileName person={draft.owner} />}
              />
              <PanelPerson
                roleLabel={SALES_PIC_LABEL}
                name={draft.sales_person?.name}
                nameContent={
                  draft.sales_person ? (
                    <SalesProfile
                      {...draft.sales_person}
                      divisionId={draft.sales_division?.id}
                    />
                  ) : undefined
                }
              />
            </div>
          </div>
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
