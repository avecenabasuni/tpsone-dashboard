// Import dari Google: pindai agenda dan email milik user sendiri, tinjau
// usulan AI di layar konfirmasi, lalu simpan ke Aktivitas, Funnel, atau
// Sertifikasi. Tidak ada yang tersimpan sebelum user menyetujuinya.
import { addDays, todayJakarta } from "@shared/dates";
import { FUNNEL_STATUS_LABELS, FUNNEL_STATUSES } from "@shared/funnel-status";
import {
  IMPORT_TARGET_LABELS,
  IMPORT_TARGET_VALUES,
  type ImportTarget,
} from "@shared/schemas/google-import";
import { holdsDeals } from "@shared/tenant";
import type { ImportBatchDetail, ImportCandidateView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  CalendarDays,
  ExternalLink,
  Loader2,
  Mail,
  ScanSearch,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import {
  EntityCombobox,
  type EntityOption,
} from "@/components/entity-combobox";
import { GoogleAutoScanCard } from "@/components/google-auto-scan-card";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput, displayDate } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { displayValue } from "@/components/update-editor";
import { UpdateInbox } from "@/components/update-inbox";
import { WhatsAppSettings } from "@/components/whatsapp-settings";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { externalToolsEnabled } from "@/lib/external-tools";
import { refreshProjectData } from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { selectionKey } from "@/lib/tenant-selection";
import { cn } from "@/lib/utils";

const FILTERS = ["all", ...IMPORT_TARGET_VALUES, "failed"] as const;
export const Route = createFileRoute("/_authed/google-import")({
  validateSearch: z.object({
    project: z.string().max(64).optional(),
    tab: z.enum(["review", "google", "whatsapp"]).optional(),
    source: z.string().max(48).optional().catch(undefined),
    status: z.string().max(48).optional().catch(undefined),
    kind: z.string().max(48).optional().catch(undefined),
    offset: z.number().int().min(0).optional().catch(undefined),
    target: z.enum(FILTERS).optional().catch(undefined),
    batch: z.string().max(64).optional(),
  }),
  component: UpdateInboxPage,
});

function UpdateInboxPage() {
  const { me } = Route.useRouteContext();
  const { tab, batch } = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!externalToolsEnabled) {
    return (
      <div className="page-stack">
        <PageHeader title="Update Inbox" />
        <UpdateInbox />
      </div>
    );
  }
  return (
    <div className="page-stack">
      <Tabs
        value={
          tab === "whatsapp" && !me.actor.isAdmin ? "review" : (tab ?? "review")
        }
        onValueChange={(next) =>
          void navigate({
            search: (prev) => ({
              ...prev,
              tab: next === "google" || next === "whatsapp" ? next : undefined,
            }),
          })
        }
        className="min-w-0 gap-5"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <PageHeader title="Update Inbox" />
          <TabsList
            aria-label="Update Inbox"
            className="max-w-full justify-start overflow-x-auto"
          >
            <TabsTrigger value="review">Usulan</TabsTrigger>
            <TabsTrigger value="google">Google</TabsTrigger>
            {me.actor.isAdmin && (
              <TabsTrigger value="whatsapp">WhatsApp</TabsTrigger>
            )}
          </TabsList>
        </div>
        <TabsContent className="min-w-0" value="review">
          <UpdateInbox />
        </TabsContent>
        <TabsContent className="min-w-0" value="google">
          <GoogleImportPage initialBatch={batch} />
        </TabsContent>
        {me.actor.isAdmin && (
          <TabsContent className="min-w-0" value="whatsapp">
            <WhatsAppSettings
              inbox
              tenants={me.tenants.access.filter((t) => holdsDeals(t.division))}
            />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

const batchesKey = () => [selectionKey(), "google-import", "batches"] as const;
const batchKey = (id: string) =>
  [selectionKey(), "google-import", "batch", id] as const;

type Filter = (typeof FILTERS)[number];
const FILTER_LABELS: Record<Filter, string> = {
  all: "Semua",
  ...IMPORT_TARGET_LABELS,
  failed: "Gagal",
};
const STATUS_LABELS: Record<ImportCandidateView["status"], string> = {
  pending: "Menunggu",
  imported: "Tersimpan",
  skipped: "Dilewati",
  failed: "Gagal",
};
const COMMIT_CHUNK = 10;

function GoogleImportPage({ initialBatch }: { initialBatch?: string }) {
  const queryClient = useQueryClient();
  const today = todayJakarta();
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [sources, setSources] = useState<string[]>(["calendar", "gmail"]);
  const navigate = Route.useNavigate();
  const setBatchId = (id: string) =>
    void navigate({
      search: (prev) => ({ ...prev, batch: id, target: undefined }),
    });

  const batches = useQuery({
    queryKey: batchesKey(),
    queryFn: () => unwrap(api.api["google-import"].batches.$get()),
  });
  const activeId = initialBatch ?? batches.data?.items[0]?.id ?? null;

  const scan = useMutation({
    mutationFn: () =>
      unwrap(
        api.api["google-import"].scan.$post({
          json: {
            from,
            to,
            sources: sources as ("calendar" | "gmail")[],
          },
        }),
      ),
    onSuccess: async (batch) => {
      queryClient.setQueryData(batchKey(batch.id), batch);
      setBatchId(batch.id);
      await queryClient.invalidateQueries({ queryKey: batchesKey() });
      toast.success(
        batch.candidates.length === 0
          ? "Tidak ada agenda atau email baru di rentang ini."
          : `${batch.candidates.length} usulan siap ditinjau.`,
      );
    },
    onError: toastApiError,
  });

  return (
    <div className="@container/import flex flex-col gap-6">
      <div className="grid gap-4 @min-[1180px]/import:grid-cols-[minmax(48rem,1.7fr)_minmax(0,1fr)]">
        <Card className="@container/scan min-w-0">
          <CardContent className="flex flex-col gap-4">
            <h2 className="text-lg font-semibold">Pemindaian Manual</h2>
            <form
              className="grid items-end gap-4 @min-[400px]/scan:grid-cols-2 @min-[768px]/scan:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_max-content]"
              onSubmit={(event) => {
                event.preventDefault();
                if (sources.length > 0) scan.mutate();
              }}
            >
              <label
                htmlFor="gi-from"
                className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold"
              >
                Tanggal Mulai
                <DateInput
                  id="gi-from"
                  value={from}
                  max={to}
                  onValueChange={setFrom}
                />
              </label>
              <label
                htmlFor="gi-to"
                className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold"
              >
                Tanggal Akhir
                <DateInput
                  id="gi-to"
                  value={to}
                  min={from}
                  max={today}
                  onValueChange={setTo}
                />
              </label>
              <div className="grid items-end gap-4 @min-[400px]/scan:col-span-2 @min-[400px]/scan:grid-cols-[max-content_1fr] @min-[768px]/scan:col-span-1">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span id="gi-source" className="text-sm font-semibold">
                    Sumber
                  </span>
                  <ToggleGroup
                    type="multiple"
                    variant="outline"
                    value={sources}
                    onValueChange={setSources}
                    aria-labelledby="gi-source"
                    className="w-full @min-[400px]/scan:w-fit [&>button]:flex-1"
                  >
                    <ToggleGroupItem value="calendar">
                      <CalendarDays />
                      Calendar
                    </ToggleGroupItem>
                    <ToggleGroupItem value="gmail">
                      <Mail />
                      Gmail
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
                <Button
                  type="submit"
                  className="@min-[768px]/scan:min-w-32"
                  aria-busy={scan.isPending}
                  disabled={scan.isPending || sources.length === 0}
                >
                  {scan.isPending ? (
                    <Loader2 className="motion-safe:animate-spin" />
                  ) : (
                    <ScanSearch />
                  )}
                  {scan.isPending ? "Memindai…" : "Pindai"}
                </Button>
              </div>
            </form>
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>
                Pilih rentang hingga 31 hari. RADAR memindai maksimal 50 item
                sekaligus. Agenda dan email yang sudah dipindai tidak diusulkan
                lagi.
              </p>
              <p>
                AI menggunakan judul, tanggal, pengirim atau peserta, dan
                cuplikan email untuk mengusulkan aktivitas, perubahan deal, dan
                sertifikasi.
              </p>
            </div>
          </CardContent>
        </Card>
        <GoogleAutoScanCard />
      </div>

      {batches.isPending ? (
        <LoadingBlock label="Memuat data impor…">
          <Skeleton className="h-64 rounded-3xl" />
        </LoadingBlock>
      ) : batches.isError ? (
        <QueryError
          error={batches.error}
          onRetry={() => void batches.refetch()}
        />
      ) : activeId ? (
        <>
          {batches.data.items.length > 1 ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Riwayat Pindai</span>
              <Select value={activeId} onValueChange={setBatchId}>
                <SelectTrigger
                  className="w-full min-w-0 sm:w-auto"
                  aria-label="Riwayat Pindai"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {batches.data.items.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {displayDate(b.from)} s.d. {displayDate(b.to)},{" "}
                      {b.item_count} item, {b.counts.pending} menunggu
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <BatchReview key={activeId} batchId={activeId} />
        </>
      ) : (
        <EmptyState
          title="Belum ada hasil pemindaian"
          description="Pilih rentang tanggal dan sumber, lalu tekan Pindai."
        />
      )}
    </div>
  );
}

function BatchReview({ batchId }: { batchId: string }) {
  const queryClient = useQueryClient();
  const batch = useQuery({
    queryKey: batchKey(batchId),
    queryFn: () =>
      unwrap(
        api.api["google-import"].batches[":id"].$get({
          param: { id: batchId },
        }),
      ),
  });
  const { target: filter = "all" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const setFilter = (value: Filter) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        batch: batchId,
        target: value === "all" ? undefined : value,
      }),
      replace: true,
      resetScroll: false,
    });
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmation, setConfirmation] = useState<{
    ids: string[];
    description: ReactNode;
    rows: ImportCandidateView[];
  } | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const replaceRows = (rows: ImportCandidateView[]) =>
    queryClient.setQueryData<ImportBatchDetail>(batchKey(batchId), (old) =>
      old
        ? {
            ...old,
            candidates: old.candidates.map(
              (c) => rows.find((r) => r.id === c.id) ?? c,
            ),
          }
        : old,
    );

  const candidates = batch.data?.candidates ?? [];
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (
        filter === "failed"
          ? c.status !== "failed"
          : filter !== "all" && c.target !== filter
      ) {
        return false;
      }
      if (!term) return true;
      return `${c.source.title} ${c.fields.summary} ${c.fields.customer ?? ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [candidates, filter, search]);
  const actionable = visible.filter(
    (c) => c.status === "pending" || c.status === "failed",
  );
  const chosen = actionable.filter((c) => selected.has(c.id));

  async function commit(
    ids: string[],
    frozen?: ImportCandidateView[],
    distinct = false,
  ) {
    const confirmed = !!frozen;
    const rows = frozen ?? candidates.filter((c) => ids.includes(c.id));
    if (
      frozen?.some(
        (row) =>
          candidates.find((c) => c.id === row.id)?.version !== row.version,
      )
    ) {
      setConfirmation(null);
      toast.error("Data berubah. Periksa dan konfirmasikan kembali.");
      return;
    }
    const changes = candidates.filter(
      (c) =>
        ids.includes(c.id) && c.target === "project" && c.fields.funnel_status,
    );
    if (changes.length && !confirmed) {
      setConfirmation({
        ids,
        rows: structuredClone(rows),
        description: (
          <span className="grid max-h-[50svh] gap-3 overflow-y-auto text-left [overflow-wrap:anywhere]">
            {changes.map((c) => (
              <span className="grid gap-1" key={c.id}>
                <strong>
                  {c.match
                    ? `${c.match.label} (${c.match.id})`
                    : c.source.title}
                </strong>
                <span>{c.fields.summary}</span>
                <span>
                  Ubah status funnel menjadi{" "}
                  {displayValue(
                    "funnel_status",
                    c.fields.funnel_status ?? null,
                  )}
                  .
                </span>
              </span>
            ))}
          </span>
        ),
      });
      return;
    }
    setProgress({ done: 0, total: ids.length });
    let imported = 0;
    let failed = 0;
    try {
      for (let i = 0; i < ids.length; i += COMMIT_CHUNK) {
        const chunk = ids.slice(i, i + COMMIT_CHUNK);
        const result = await unwrap(
          api.api["google-import"].commit.$post({
            json: {
              ids: chunk,
              confirmed,
              snapshots: Object.fromEntries(
                rows
                  .filter((c) => chunk.includes(c.id))
                  .map((c) => [
                    c.id,
                    {
                      version: c.version,
                      association_revision: c.association_revision,
                      fields: c.fields,
                      target: c.target,
                      match: c.match,
                    },
                  ]),
              ),
              distinct: distinct
                ? Object.fromEntries(chunk.map((id) => [id, true]))
                : undefined,
              versions: Object.fromEntries(
                rows
                  .filter((c) => chunk.includes(c.id))
                  .map((c) => [c.id, c.version ?? 0]),
              ),
            },
          }),
        );
        replaceRows(result.items);
        imported += result.items.filter((r) => r.status === "imported").length;
        failed += result.items.filter((r) => r.status === "failed").length;
        setProgress({
          done: Math.min(i + chunk.length, ids.length),
          total: ids.length,
        });
      }
      if (failed > 0) {
        const options = {
          duration: 8000,
          description: "Lihat alasannya di kolom Status.",
        };
        if (imported > 0) {
          toast.warning(
            `${imported} baris tersimpan. ${failed} gagal disimpan.`,
            options,
          );
        } else {
          toast.error(`${failed} baris gagal disimpan.`, options);
        }
      } else if (imported > 0) toast.success(`${imported} baris tersimpan.`);
      setSelected(
        (prev) => new Set([...prev].filter((id) => !ids.includes(id))),
      );
    } catch (error) {
      toastApiError(error);
    } finally {
      setConfirmation(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: batchesKey() }),
        refreshProjectData(queryClient),
        queryClient.invalidateQueries({
          queryKey: queryKeys.certifications.all,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.notifications.all,
        }),
      ]);
      setProgress(null);
    }
  }

  const skip = useMutation({
    mutationFn: (ids: string[]) =>
      unwrap(api.api["google-import"].skip.$post({ json: { ids } })),
    onSuccess: async (_data, ids) => {
      replaceRows(
        candidates
          .filter((c) => ids.includes(c.id))
          .map((c) => ({ ...c, status: "skipped" as const })),
      );
      setSelected(
        (prev) => new Set([...prev].filter((id) => !ids.includes(id))),
      );
      toast.success(`${ids.length} baris dilewati.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: batchesKey() }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.notifications.all,
        }),
      ]);
    },
    onError: toastApiError,
  });

  const retarget = useMutation({
    mutationFn: async (input: { ids: string[]; target: ImportTarget }) => {
      const rows: ImportCandidateView[] = [];
      for (const id of input.ids) {
        rows.push(
          await unwrap(
            api.api["google-import"].candidates[":id"].$patch({
              param: { id },
              json: { target: input.target },
            }),
          ),
        );
      }
      return rows;
    },
    onSuccess: (rows) => {
      replaceRows(rows);
      toast.success(`Tujuan ${rows.length} baris diubah.`);
    },
    onError: toastApiError,
  });

  if (batch.isPending)
    return (
      <LoadingBlock label="Memuat data impor…">
        <Skeleton className="h-64 rounded-3xl" />
      </LoadingBlock>
    );
  if (batch.isError) {
    return (
      <QueryError error={batch.error} onRetry={() => void batch.refetch()} />
    );
  }
  if (candidates.length === 0) {
    return (
      <EmptyState
        title="Tidak ada usulan baru"
        description="Semua agenda dan email di rentang ini sudah pernah dipindai atau diabaikan."
      />
    );
  }

  const busy = progress !== null || skip.isPending || retarget.isPending;
  const allChosen =
    actionable.length > 0 && chosen.length === actionable.length;

  return (
    <section aria-label="Konfirmasi Import" className="flex flex-col gap-4">
      {confirmation && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirmation(null);
          }}
          title="Terapkan perubahan funnel?"
          description={confirmation.description}
          confirmLabel="Setujui dan simpan"
          pending={busy}
          onConfirm={() => void commit(confirmation.ids, confirmation.rows)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={filter}
          onValueChange={(value) => value && setFilter(value as Filter)}
          aria-label="Saring tujuan"
          className="flex-wrap justify-start"
        >
          {FILTERS.map((f) => {
            const count =
              f === "all"
                ? candidates.length
                : f === "failed"
                  ? candidates.filter((c) => c.status === "failed").length
                  : candidates.filter((c) => c.target === f).length;
            return (
              <ToggleGroupItem key={f} value={f}>
                {FILTER_LABELS[f]}
                <span className="text-muted-foreground tabular-nums">
                  {count}
                </span>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
        <Input
          type="search"
          className="min-w-0 flex-1 basis-64"
          placeholder="Cari judul, ringkasan, atau customer"
          aria-label="Cari usulan"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <p role="status" className="text-sm text-muted-foreground">
        {visible.length} terlihat, {selected.size} terpilih, {chosen.length}{" "}
        siap diproses
        {chosen.length < selected.size &&
          " (hanya pilihan aktif yang terlihat)"}
      </p>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-card p-2 max-sm:[&>button]:min-h-11">
        <label
          htmlFor="gi-select-all"
          className="flex min-h-11 items-center gap-2 px-2 text-sm"
        >
          <Checkbox
            id="gi-select-all"
            checked={allChosen}
            onCheckedChange={(checked) =>
              setSelected((prev) => {
                const next = new Set(prev);
                for (const c of actionable) {
                  if (checked) next.add(c.id);
                  else next.delete(c.id);
                }
                return next;
              })
            }
            aria-label="Pilih semua usulan aktif yang terlihat"
            disabled={busy || !actionable.length}
          />
          Pilih semua yang terlihat
        </label>
        {chosen.length > 0 ? (
          <>
            <Select
              disabled={busy}
              onValueChange={(target) =>
                retarget.mutate({
                  ids: chosen.map((c) => c.id),
                  target: target as ImportTarget,
                })
              }
            >
              <SelectTrigger
                className="h-9 w-auto min-w-40"
                aria-label="Ubah tujuan terpilih"
              >
                <SelectValue placeholder="Pilih tujuan" />
              </SelectTrigger>
              <SelectContent>
                {IMPORT_TARGET_VALUES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {IMPORT_TARGET_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              disabled={chosen.length === 0 || busy}
              onClick={() => void commit(chosen.map((c) => c.id))}
            >
              Simpan {chosen.length} usulan
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-border"
              disabled={chosen.length === 0 || busy}
              onClick={() => skip.mutate(chosen.map((c) => c.id))}
            >
              Lewati
            </Button>
          </>
        ) : null}
        {progress ? (
          <span
            className="flex items-center gap-2 text-muted-foreground text-sm"
            role="status"
          >
            <Loader2 className="size-4 motion-safe:animate-spin" />
            Menyimpan {progress.done}/{progress.total}
          </span>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Tidak ada baris untuk saringan ini.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((candidate) => (
            <CandidateRow
              key={candidate.id + ":" + candidate.version}
              candidate={candidate}
              selected={selected.has(candidate.id)}
              onSelect={(checked) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (checked) next.add(candidate.id);
                  else next.delete(candidate.id);
                  return next;
                })
              }
              onChanged={(row) => replaceRows([row])}
              onCommit={(distinct) =>
                void commit([candidate.id], undefined, distinct)
              }
              disabled={busy}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function confidenceTone(value: number): string {
  if (value >= 75) return "text-positive";
  if (value >= 45) return "text-warning";
  return "text-negative";
}

function CandidateRow({
  candidate,
  selected,
  onSelect,
  onChanged,
  onCommit,
  disabled,
}: {
  candidate: ImportCandidateView;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  onChanged: (row: ImportCandidateView) => void;
  onCommit: (distinct?: boolean) => void;
  disabled: boolean;
}) {
  const [summary, setSummary] = useState(candidate.fields.summary);
  const [extracting, setExtracting] = useState<ImportCandidateView | null>(
    null,
  );
  const client = useQueryClient();
  const extract = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.intelligence.google({
          param: { id: candidate.id },
          json: { version: extracting?.version ?? 0 },
        }),
      ),
    onSuccess: async () => {
      setExtracting(null);
      toast.success("Permintaan diterima. Cek tab Usulan setelah pemrosesan.");
      await client.invalidateQueries({ queryKey: queryKeys.intelligence.all });
    },
    onError: toastApiError,
  });
  const editable =
    candidate.status === "pending" || candidate.status === "failed";
  const update = useMutation({
    mutationFn: (
      json: Parameters<
        (typeof api.api)["google-import"]["candidates"][":id"]["$patch"]
      >[0]["json"],
    ) =>
      unwrap(
        api.api["google-import"].candidates[":id"].$patch({
          param: { id: candidate.id },
          json: { ...json, version: candidate.version },
        }),
      ),
    onSuccess: onChanged,
    onError: toastApiError,
  });
  const ignore = useMutation({
    mutationFn: (kind: "sender" | "title") =>
      unwrap(
        api.api["google-import"].ignore.$post({
          json: { candidate_id: candidate.id, kind },
        }),
      ),
    onSuccess: () => {
      onChanged({ ...candidate, status: "skipped" });
      toast.success("Tidak akan disarankan lagi.");
    },
    onError: toastApiError,
  });
  const Icon = candidate.source.kind === "calendar" ? CalendarDays : Mail;

  return (
    <li
      className={cn(
        "rounded-3xl bg-card p-4 transition-opacity duration-200 sm:p-5",
        !editable && "opacity-70",
      )}
    >
      <div className="grid gap-4 lg:grid-cols-[auto_minmax(0,1.1fr)_minmax(0,1.6fr)_auto]">
        <label
          htmlFor={`select-${candidate.id}`}
          className="flex min-h-11 items-center gap-2 text-sm lg:self-start"
        >
          <Checkbox
            id={`select-${candidate.id}`}
            checked={selected}
            disabled={!editable || disabled}
            onCheckedChange={(checked) => onSelect(checked === true)}
            aria-label={`Pilih ${candidate.source.title}`}
          />
          <span className="lg:hidden">Pilih usulan</span>
        </label>

        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-2 text-muted-foreground text-xs">
            <Icon className="size-3.5" aria-hidden="true" />
            {candidate.source.kind === "calendar" ? "Agenda" : "Email"}
            <span>
              {displayDate(candidate.source.date) || candidate.source.date}
            </span>
          </span>
          <span className="font-medium [overflow-wrap:anywhere]">
            {candidate.source.title}
          </span>
          {candidate.source.from ? (
            <span className="truncate text-muted-foreground text-xs">
              {candidate.source.from}
            </span>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            {candidate.source.link ? (
              <a
                href={candidate.source.link}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
              >
                Buka sumber
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            ) : null}
            {editable ? (
              <>
                {candidate.source.kind === "gmail" && candidate.source.from ? (
                  <button
                    type="button"
                    className="text-muted-foreground underline-offset-4 hover:underline"
                    onClick={() => ignore.mutate("sender")}
                  >
                    Abaikan pengirim ini
                  </button>
                ) : null}
                {candidate.source.kind === "calendar" ? (
                  <button
                    type="button"
                    className="text-muted-foreground underline-offset-4 hover:underline"
                    onClick={() => ignore.mutate("title")}
                  >
                    Abaikan agenda ini
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={candidate.target}
              disabled={!editable || disabled}
              onValueChange={(target) =>
                update.mutate({ target: target as ImportTarget })
              }
            >
              <SelectTrigger
                className="h-9 w-40"
                aria-label={`Tujuan ${candidate.source.title}`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {IMPORT_TARGET_VALUES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {IMPORT_TARGET_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span
              className={cn(
                "text-xs tabular-nums",
                confidenceTone(candidate.confidence),
              )}
            >
              Keyakinan AI {candidate.confidence}%
            </span>
          </div>
          {candidate.target !== "ignore" ? (
            <label
              htmlFor={`summary-${candidate.id}`}
              className="grid gap-1 text-sm"
            >
              Ringkasan
              <Textarea
                id={`summary-${candidate.id}`}
                rows={2}
                value={summary}
                disabled={!editable}
                maxLength={2000}
                onChange={(event) => setSummary(event.target.value)}
                onBlur={() => {
                  if (summary !== candidate.fields.summary) {
                    update.mutate({ fields: { summary } });
                  }
                }}
              />
            </label>
          ) : null}
          {candidate.target === "project" || candidate.target === "activity" ? (
            <ProjectMatch
              candidate={candidate}
              disabled={!editable || disabled || update.isPending}
              onPick={(id) => update.mutate({ match_project_id: id })}
              onStatus={(status) =>
                update.mutate({ fields: { funnel_status: status } })
              }
            />
          ) : null}
          {candidate.target === "certification" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label
                htmlFor={`cert-name-${candidate.id}`}
                className="grid gap-1 text-sm"
              >
                Nama Sertifikasi/Training
                <Input
                  id={`cert-name-${candidate.id}`}
                  defaultValue={candidate.fields.cert_name ?? ""}
                  disabled={!editable}
                  onBlur={(event) =>
                    event.target.value !== (candidate.fields.cert_name ?? "") &&
                    update.mutate({ fields: { cert_name: event.target.value } })
                  }
                />
              </label>
              <label
                htmlFor={`cert-issuer-${candidate.id}`}
                className="grid gap-1 text-sm"
              >
                Penerbit
                <Input
                  id={`cert-issuer-${candidate.id}`}
                  defaultValue={candidate.fields.cert_issuer ?? ""}
                  disabled={!editable}
                  onBlur={(event) =>
                    event.target.value !==
                      (candidate.fields.cert_issuer ?? "") &&
                    update.mutate({
                      fields: { cert_issuer: event.target.value },
                    })
                  }
                />
              </label>
            </div>
          ) : null}
          {candidate.target === "activity" &&
          candidate.match?.kind === "customer" ? (
            <span className="text-muted-foreground text-xs">
              Customer cocok: {candidate.match.label}
            </span>
          ) : null}
          {(candidate.target === "activity" ||
            candidate.target === "project") &&
            candidate.match?.kind === "project" &&
            candidate.status !== "skipped" && (
              <div className="flex flex-wrap gap-2">
                {candidate.status === "failed" &&
                  candidate.conflict_code === "funnel_conflict" &&
                  candidate.review_state && (
                    <div className="grid gap-1 text-sm">
                      <span className="font-medium">
                        Keputusan saat Konflik
                      </span>
                      <span>
                        Status Funnel:{" "}
                        {displayValue(
                          "funnel_status",
                          candidate.review_state.funnel_status,
                        )}
                      </span>
                      <span>
                        Stage Teknis:{" "}
                        {displayValue(
                          "stage",
                          candidate.review_state.current_stage,
                        )}
                      </span>
                    </div>
                  )}
                {candidate.status === "failed" &&
                  candidate.conflict_code === "funnel_conflict" &&
                  candidate.review_state && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled || update.isPending}
                      onClick={() =>
                        update.mutate({
                          match_project_id: candidate.match?.id,
                          rebase: true,
                          change_closed: ["won", "lost", "dropped"].includes(
                            candidate.review_state?.funnel_status ?? "",
                          ),
                          funnel_revision:
                            candidate.review_state?.funnel_revision,
                        })
                      }
                    >
                      {["won", "lost", "dropped"].includes(
                        candidate.review_state.funnel_status,
                      )
                        ? "Izinkan perubahan deal tertutup"
                        : "Gunakan keputusan terbaru sebagai acuan"}
                    </Button>
                  )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled || update.isPending || extract.isPending}
                  onClick={() => setExtracting(structuredClone(candidate))}
                >
                  Usulkan update project
                </Button>
                {extracting && (
                  <ConfirmDialog
                    open
                    onOpenChange={(open) => {
                      if (!open) setExtracting(null);
                    }}
                    pending={extract.isPending}
                    title="Gunakan sumber Google untuk usulan?"
                    description={`Judul, pengirim, tanggal, dan cuplikan sumber akan diproses untuk ${extracting.match?.label} (${extracting.match?.id}). Tinjau usulan terpisah sebelum diterapkan.`}
                    confirmLabel="Proses sumber"
                    onConfirm={() => extract.mutate()}
                  />
                )}
              </div>
            )}
        </div>

        <div className="flex flex-row flex-wrap items-center justify-between gap-2 lg:flex-col lg:items-end max-sm:[&>button]:min-h-11">
          <Badge
            variant={candidate.status === "failed" ? "destructive" : "outline"}
            className={cn(
              candidate.status === "imported" &&
                "border-positive text-positive",
            )}
          >
            {STATUS_LABELS[candidate.status]}
          </Badge>
          {editable && candidate.conflict_code === "duplicate_activity" && (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || update.isPending}
              onClick={() => onCommit(true)}
            >
              Konfirmasi aktivitas terpisah
            </Button>
          )}
          {editable && candidate.target !== "ignore" ? (
            <Button
              size="sm"
              variant="outline"
              className="border-border"
              disabled={disabled || update.isPending}
              onClick={() => onCommit()}
            >
              Simpan
            </Button>
          ) : null}
        </div>
      </div>
      {candidate.error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-sm"
        >
          {candidate.error}
        </p>
      ) : null}
    </li>
  );
}

function ProjectMatch({
  candidate,
  disabled,
  onPick,
  onStatus,
}: {
  candidate: ImportCandidateView;
  disabled: boolean;
  onPick: (projectId: string | null) => void;
  onStatus: (status: (typeof FUNNEL_STATUSES)[number] | null) => void;
}) {
  const value: EntityOption | null =
    candidate.match?.kind === "project"
      ? { id: candidate.match.id, label: candidate.match.label }
      : null;
  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)]">
      <EntityCombobox
        value={value}
        onChange={(option) => onPick(option?.id ?? null)}
        placeholder={
          candidate.target === "activity"
            ? "Tautkan project (opsional)"
            : candidate.fields.customer
              ? `Pilih project ${candidate.fields.customer}`
              : "Pilih project yang diupdate"
        }
        searchPlaceholder="Cari customer"
        queryKey={(q) => [selectionKey(), "google-import", "project-search", q]}
        search={async (q) => {
          const result = await unwrap(
            api.api.projects.$get({
              query: { q, status: "open", page_size: "10" },
            }),
          );
          return result.items.map((p) => ({
            id: p.id,
            label: p.customer.name,
            hint: `${p.owner.short_name}${p.products.length ? ` (${p.products.map((x) => x.name).join(", ")})` : ""}`,
          }));
        }}
        allowClear
        disabled={disabled}
      />
      {candidate.target === "project" && (
        <Select
          value={candidate.fields.funnel_status ?? "same"}
          disabled={disabled}
          onValueChange={(status) =>
            onStatus(
              status === "same"
                ? null
                : (status as (typeof FUNNEL_STATUSES)[number]),
            )
          }
        >
          <SelectTrigger aria-label="Status Funnel Baru">
            <SelectValue placeholder="Status tetap" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="same">Status tetap</SelectItem>
            {FUNNEL_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {FUNNEL_STATUS_LABELS[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {!value && candidate.target === "project" ? (
        <p className="text-muted-foreground text-xs sm:col-span-2">
          Ringkasan akan masuk ke riwayat operasional project. Untuk deal baru,
          buat project di Funnel lalu pilih di sini.
        </p>
      ) : null}
    </div>
  );
}
