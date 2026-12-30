import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ColumnChooser } from "@/components/column-chooser";
import { EmptyState } from "@/components/empty-state";
import { FilterChip } from "@/components/filter-chip";
import { ListPagination, PagedResults } from "@/components/list-pagination";
import { MobileFilters } from "@/components/mobile-filters";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { ContractPanel } from "@/components/renewals/detail";
import { ExportContracts } from "@/components/renewals/export";
import { Choice } from "@/components/renewals/fields";
import { DealDialog, ManualDialog } from "@/components/renewals/forms";
import { RenewalImportDialog } from "@/components/renewals/import";
import { ContractList, Summary } from "@/components/renewals/register";
import { RenewalReport } from "@/components/renewals/report";
import { TableScrollButtons } from "@/components/table-scroll-buttons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { ApiError, unwrap } from "@/lib/api-error";
import { PIC_LABELS } from "@/lib/project-labels";
import { queryKeys } from "@/lib/query-keys";
import { availableColumns, compact } from "@/lib/renewal-columns";
import {
  type Contract,
  filters,
  refreshRenewals,
  renewals,
  serviceLabels,
} from "@/lib/renewals";
import { creatableTenants } from "@/lib/tenant-create";

export const Route = createFileRoute("/_authed/renewals")({
  validateSearch: z.object({
    q: z.string().trim().max(200).optional().catch(undefined),
    kind: z
      .enum(Object.keys(serviceLabels) as (keyof typeof serviceLabels)[])
      .optional()
      .catch(undefined),
    status: z.enum(Object.keys(filters)).optional().catch(undefined),
    owner_id: z.string().min(1).max(64).optional().catch(undefined),
    month: z
      .string()
      .regex(/^(?:19\d{2}|20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/)
      .optional()
      .catch(undefined),
    page: z.coerce
      .number()
      .int()
      .positive()
      .max(1000000)
      .optional()
      .catch(undefined),
    sort: z.literal("latest").optional().catch(undefined),
    contract: z.string().min(1).max(64).optional().catch(undefined),
  }),
  component: RenewalsPage,
});

function RenewalsPage() {
  // Never carry a previous team's rows or an open draft across scopes.
  const { me } = Route.useRouteContext();
  return (
    <RegisterPage
      key={JSON.stringify([me.actor.personnelId, me.tenants.selected])}
    />
  );
}

function RegisterPage() {
  const { me } = Route.useRouteContext();
  const teams = creatableTenants(me, "deals").filter(
    (t) => t.division === "ps",
  );
  const canAdd =
    teams.length > 0 &&
    (me.actor.role === "staff" ||
      me.actor.isAdmin ||
      me.org.subordinate_ids.length > 0);
  const client = useQueryClient();
  const [manual, setManual] = useState(false);
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const {
    contract: panel,
    sort,
    page = 1,
    q = "",
    status,
    kind,
    owner_id,
    month,
  } = params;
  const selected = { status, kind, owner_id, month };
  const setPanel = (contract?: string) =>
    void navigate({
      search: (prev) => ({ ...prev, contract }),
      replace: true,
      resetScroll: false,
    });
  const [deal, setDeal] = useState<Contract>();
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState(q);
  const debounced = useDebouncedValue(search.trim());
  const latest = useRef({ navigate, q });
  latest.current = { navigate, q };
  useEffect(() => {
    const { navigate, q } = latest.current;
    if (debounced === q) return;
    void navigate({
      search: (prev) => ({
        ...prev,
        q: debounced || undefined,
        page: undefined,
      }),
      replace: true,
      resetScroll: false,
    });
  }, [debounced]);
  useEffect(
    () => setSearch((current) => (current.trim() === q ? current : q)),
    [q],
  );
  const setPage = (page: number) =>
    void navigate({
      search: (prev) => ({ ...prev, page: page > 1 ? page : undefined }),
      resetScroll: false,
    });
  const desktop = useWideScreen();
  const [viewport, setViewport] = useState<HTMLElement | null>(null);
  const query = {
    ...selected,
    sort,
    q: q || undefined,
    page: String(page),
    limit: "20",
  };
  const scope = queryKeys.renewals.all;
  const result = useQuery({
    queryKey: [...scope, "list", query],
    queryFn: async () => ({
      ...(await unwrap(renewals.list({ query }))),
      filterKey: JSON.stringify([status, kind, owner_id, month, q, sort]),
    }),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[0] === scope[0] ? previous : undefined,
    staleTime: 0,
  });
  const data =
    result.error instanceof ApiError && [401, 403].includes(result.error.status)
      ? undefined
      : result.data;
  const [hidden, setHidden] = useState<string[]>(compact);
  const commercial = me.tenants.access.some(
    (team) => team.division === "ps" && me.tenants.selected.includes(team.id),
  );
  const options = availableColumns(commercial);
  const visible = options
    .filter((c) => !(desktop ? hidden : compact).includes(c.id))
    .map((c) => c.id);
  const changing = result.isPlaceholderData || search.trim() !== q;
  const lastPage = data
    ? Math.max(1, Math.ceil(data.total / data.limit))
    : page;
  useEffect(() => {
    if (!changing && !result.isError && page > lastPage)
      void navigate({
        search: (prev) => ({
          ...prev,
          page: lastPage > 1 ? lastPage : undefined,
        }),
        replace: true,
        resetScroll: false,
      });
  }, [changing, result.isError, page, lastPage, navigate]);
  const count = Object.values(selected).filter(Boolean).length;
  const active = !!q || count > 0;
  const chips = [
    {
      key: "status",
      label: "Status Renewal",
      value: status && filters[status as keyof typeof filters],
    },
    { key: "kind", label: "Jenis Renewal", value: kind && serviceLabels[kind] },
    {
      key: "owner_id",
      label: PIC_LABELS.ps,
      value:
        owner_id &&
        (data?.owners.find((o) => o.id === owner_id)?.name ??
          (data ? "PIC tidak tersedia" : "Memuat PIC…")),
    },
    {
      key: "month",
      label: "Bulan Berakhir",
      value:
        month &&
        new Date(`${month}-01`).toLocaleDateString("id-ID", {
          timeZone: "Asia/Jakarta",
          month: "long",
          year: "numeric",
        }),
    },
  ] as const;
  function clearSearch() {
    setSearch("");
    searchInput.current?.focus();
    void navigate({
      search: (prev) => ({ ...prev, q: undefined, page: undefined }),
      replace: true,
      resetScroll: false,
    });
  }
  function update(name: keyof typeof selected, value: string) {
    void navigate({
      search: (prev) => ({
        ...prev,
        page: undefined,
        [name]: value === "all" || !value ? undefined : value,
      }),
      replace: true,
      resetScroll: false,
    });
  }
  function reset() {
    setSearch("");
    void navigate({ search: { sort }, replace: true, resetScroll: false });
  }
  const feedback = result.isError
    ? data
      ? "Muat ulang gagal. Hasil sebelumnya masih ditampilkan."
      : null
    : changing && data
      ? "Memperbarui daftar… Hasil sebelumnya masih ditampilkan."
      : result.isFetching && data
        ? "Memperbarui kontrak…"
        : active && data?.items.length
          ? `${data.total.toLocaleString("id-ID")} hasil`
          : null;
  const controls = (
    <>
      <Choice
        id="renewal-status"
        label="Status Renewal"
        value={selected.status ?? "all"}
        options={{ all: "Semua status", ...filters }}
        onChange={(v) => update("status", v)}
      />
      <Choice
        id="renewal-kind"
        label="Jenis Renewal"
        value={selected.kind ?? "all"}
        options={{ all: "Semua jenis renewal", ...serviceLabels }}
        onChange={(v) => update("kind", v)}
      />
      <Choice
        id="renewal-owner"
        label={PIC_LABELS.ps}
        value={selected.owner_id ?? "all"}
        options={{
          all: "Semua PIC",
          ...(selected.owner_id
            ? {
                [selected.owner_id]: data
                  ? "PIC tidak tersedia"
                  : "Memuat PIC…",
              }
            : {}),
          ...Object.fromEntries(
            (data?.owners ?? []).map((o) => [o.id, o.name]),
          ),
        }}
        onChange={(v) => update("owner_id", v)}
      />
      <label
        htmlFor="filter-month"
        className="grid gap-1.5 text-sm font-semibold"
      >
        Bulan Berakhir
        <Input
          id="filter-month"
          name="month"
          type="month"
          min="1900-01"
          max="2200-12"
          value={selected.month ?? ""}
          onChange={(e) => update("month", e.target.value)}
        />
      </label>
    </>
  );
  return (
    <div className="page-stack">
      <PageHeader
        title="Renewals"
        actions={
          <>
            <RenewalReport initialYear={month?.slice(0, 4)} show={setPanel} />
            {canAdd && data && (
              <RenewalImportDialog
                readOnly={!!data.read_only}
                onImported={() => {
                  void refreshRenewals(client);
                }}
              />
            )}
            {canAdd && (
              <Button
                disabled={!data}
                className="max-sm:min-h-11 max-sm:px-3"
                onClick={() => setManual(true)}
              >
                <Plus aria-hidden className="max-sm:hidden" />
                Tambah kontrak
              </Button>
            )}
          </>
        }
      />
      {data ? (
        <Summary
          summary={data.summary}
          commercial={commercial}
          status={selected.status}
          choose={(v) => update("status", v === selected.status ? "" : v)}
        />
      ) : result.isPending ? (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 lg:h-28" />
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="relative min-w-0 flex-1 basis-40">
          <Search
            className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            ref={searchInput}
            type="search"
            name="q"
            autoComplete="off"
            value={search}
            maxLength={200}
            aria-label="Cari kontrak"
            placeholder={
              !desktop
                ? "Cari kontrak"
                : commercial
                  ? "Cari customer, produk, atau nomor kontrak"
                  : "Cari customer atau produk"
            }
            className="pl-9 pr-2"
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {desktop ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline">
                <SlidersHorizontal aria-hidden />
                Filter{count ? ` (${count})` : ""}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              aria-label="Filter Kontrak"
              className="grid gap-4 w-80 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain"
            >
              {controls}
            </PopoverContent>
          </Popover>
        ) : (
          <MobileFilters count={count} reset={reset}>
            {controls}
          </MobileFilters>
        )}
        {desktop && <TableScrollButtons viewport={viewport} />}
        {desktop && (
          <ColumnChooser
            columns={options}
            hidden={hidden}
            compact={compact}
            compactLabel="Tampilan ringkas"
            onChange={setHidden}
          />
        )}
        <ExportContracts
          query={query}
          visible={visible}
          disabled={!data?.items.length || changing || result.isError}
        />
      </div>
      <div
        className={
          active || feedback ? "flex flex-wrap items-center gap-2" : "sr-only"
        }
      >
        {active && (
          <fieldset
            aria-label="Filter Aktif"
            className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
          >
            {q && (
              <FilterChip
                label="Pencarian"
                value={`"${q}"`}
                onRemove={clearSearch}
              />
            )}
            {chips.map(
              ({ key, label, value }) =>
                value && (
                  <FilterChip
                    key={key}
                    label={label}
                    value={value}
                    onRemove={() => update(key, "")}
                  />
                ),
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2.5 text-muted-foreground max-sm:min-h-11"
              onClick={reset}
            >
              Reset filter
            </Button>
          </fieldset>
        )}
        <span className="ml-auto text-xs text-muted-foreground" role="status">
          {feedback}
        </span>
      </div>
      {result.isError ? (
        <QueryError
          error={result.error}
          onRetry={() => void result.refetch()}
        />
      ) : null}
      {!data && result.isError ? null : !data ||
        (page > lastPage && !changing) ? (
        <LoadingBlock label="Memuat daftar kontrak">
          <Skeleton className="h-96" />
        </LoadingBlock>
      ) : !data.items.length && changing ? (
        <Skeleton className="h-40" />
      ) : !data.items.length ? (
        <EmptyState
          title={active ? "Tidak ada kontrak yang cocok" : "Belum ada kontrak"}
          description={
            active
              ? "Coba kata kunci lain atau reset filter."
              : canAdd && !data.read_only
                ? "Tambahkan kontrak lama untuk mulai memantau masa berlakunya."
                : "Kontrak yang ditugaskan kepada Anda atau tim akan muncul di sini."
          }
        />
      ) : (
        <PagedResults
          key={data.filterKey}
          page={data.page}
          size={data.limit}
          total={data.total}
          noun="kontrak"
        >
          <ContractList
            key={data.page}
            changing={changing}
            viewportRef={setViewport}
            visible={visible}
            data={data}
            open={(item, create) =>
              create && !item.has_candidates ? setDeal(item) : setPanel(item.id)
            }
            openedId={panel ?? deal?.id}
            busy={result.isFetching || changing}
            descending={sort === "latest"}
            toggleSort={() =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  sort: prev.sort ? undefined : ("latest" as const),
                  page: undefined,
                }),
                resetScroll: false,
                replace: true,
              })
            }
          />
          {data.total > data.limit ? (
            <div className="mt-4">
              <ListPagination
                noun="kontrak"
                page={data.page}
                pageCount={Math.ceil(data.total / data.limit)}
                total={data.total}
                onPage={setPage}
              />
            </div>
          ) : null}
        </PagedResults>
      )}
      {manual && canAdd && data ? (
        <ManualDialog
          readOnly={!!data.read_only}
          me={me}
          teams={teams}
          close={() => setManual(false)}
        />
      ) : null}
      {deal ? (
        <DealDialog item={deal} close={() => setDeal(undefined)} />
      ) : null}
      {panel ? (
        <ContractPanel key={panel} id={panel} close={() => setPanel()} />
      ) : null}
    </div>
  );
}
