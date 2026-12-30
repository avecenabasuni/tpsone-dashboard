// Hoshin Plan Marketing: KPI utama dengan turunannya, target dan capaian per
// bulan. Ringkasan hanya menghitung KPI utama supaya turunan tidak dobel.
import { todayJakarta } from "@shared/dates";
import { MONTH_LABELS, monthsDone } from "@shared/hoshin";
import {
  countStatuses,
  flattenKpis,
  KPI_STATUS_LABELS,
  type KpiNode,
  kpiPeople,
  kpiTree,
  unreportedMonths,
} from "@shared/kpi";
import type { KpisResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  FileUp,
  SearchCheck,
  UserRoundCheck,
} from "lucide-react";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { SummarySkeleton } from "@/components/dashboard/dashboard-skeleton";
import { KpiStrip } from "@/components/dashboard/kpi-strip";
import { EmptyState } from "@/components/empty-state";
import { IconAction } from "@/components/icon-action";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { MARKETING_FILTERS } from "@/lib/hoshin-filters";
import { kpisQueryOptions } from "@/lib/kpi";
import { KpiDetailDialog } from "./kpi-detail-dialog";
import { KpiEditor } from "./kpi-editor";
import { KpiImportDialog } from "./kpi-import-dialog";
import { KpiPeopleDialog } from "./kpi-people-dialog";
import { KpiResultDialog } from "./kpi-result-dialog";
import { KpiStatusChart } from "./kpi-status-chart";
import { KpiCards, KpiTable } from "./kpi-table";

type MarketingFilter = (typeof MARKETING_FILTERS)[number];

const FILTER_LABELS: Record<MarketingFilter, string> = {
  ...KPI_STATUS_LABELS,
  unreported: "Belum Dilaporkan",
  check: "Perlu Diperiksa",
};

export type MarketingPlanSearch = {
  year?: number;
  kpi?: string;
  /** Akun atau `name:` diikuti nama di file. */
  level?: "main" | "child";
  pic?: string;
  category?: string;
  show?: MarketingFilter;
};

const ALL = "all";

type DialogState =
  | { kind: "detail" | "edit"; id: string }
  | { kind: "result"; id: string; month: number }
  | { kind: "import" | "people" }
  | null;

function matches(
  { show, category, pic }: MarketingPlanSearch,
  text: string,
  today: string,
) {
  const term = text.trim().toLowerCase();
  return (node: KpiNode): boolean => {
    const { item } = node;
    if (category && item.category !== category) return false;
    if (pic && (item.pic.id ?? `name:${item.pic.name}`) !== pic) return false;
    if (
      term &&
      ![item.title, item.code, item.objective].some((value) =>
        value.toLowerCase().includes(term),
      )
    ) {
      return false;
    }
    if (show === "check") return node.notes.length > 0;
    if (show === "unreported") return unreportedMonths(node, today).length > 0;
    return show === undefined || node.status === show;
  };
}

export function MarketingPlan({
  search,
  setSearch,
  canEdit,
  tabs,
}: {
  search: MarketingPlanSearch;
  setSearch: (patch: MarketingPlanSearch) => void;
  /** Admin: import, hubungkan PIC, dan ubah target. */
  canEdit: boolean;
  tabs: ReactNode;
}) {
  const today = todayJakarta();
  const thisYear = Number(today.slice(0, 4));
  const year = search.year ?? thisYear;
  const query = useQuery(kpisQueryOptions(year));
  const [dialog, setDialog] = useState<DialogState>(null);
  const close = () => setDialog(null);
  const planned = query.data?.years ?? [];
  const years = [...new Set([thisYear, thisYear + 1, year, ...planned])].sort();

  return (
    <div className="@container/dashboard page-stack">
      <PageHeader
        title="Hoshin Plan"
        controls={
          <>
            {tabs}
            <Select
              value={String(year)}
              onValueChange={(value) => setSearch({ year: Number(value) })}
            >
              <SelectTrigger
                className="ml-auto w-24"
                aria-label="Tahun Rencana"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
        actions={
          canEdit ? (
            <>
              <IconAction
                label="Hubungkan PIC"
                variant="outline"
                className="border-border"
                disabled={!query.data?.items.length}
                onClick={() => setDialog({ kind: "people" })}
              >
                <UserRoundCheck className="size-[18px]" />
              </IconAction>
              <IconAction
                label="Impor rencana Marketing"
                onClick={() => setDialog({ kind: "import" })}
              >
                <FileUp className="size-[18px]" />
              </IconAction>
            </>
          ) : null
        }
      />

      {query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <LoadingBlock
          label={`Memuat rencana Marketing ${year}…`}
          className="gap-4 @min-[900px]/dashboard:gap-6"
        >
          <SummarySkeleton />
          <Skeleton className="h-96 rounded-xl" />
        </LoadingBlock>
      ) : query.data.items.length === 0 ? (
        <EmptyState
          title={`Belum ada rencana Marketing untuk ${year}`}
          description={
            planned.length > 0
              ? `Pilih tahun lain untuk melihat rencana yang tersedia.`
              : canEdit
                ? "Impor rencana Marketing untuk melihat capaian tiap KPI."
                : "Hubungi admin untuk menambahkan rencana pada tahun yang dipilih."
          }
          action={
            planned.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-2">
                {planned.map((option) => (
                  <Button
                    key={option}
                    variant="outline"
                    onClick={() => setSearch({ year: option })}
                  >
                    Buka rencana {option}
                  </Button>
                ))}
              </div>
            ) : canEdit ? (
              <Button
                variant="outline"
                onClick={() => setDialog({ kind: "import" })}
              >
                <FileUp />
                Impor rencana
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Plan
          key={year}
          data={query.data}
          year={year}
          today={today}
          search={search}
          setSearch={setSearch}
          canEdit={canEdit}
          dialog={dialog}
          setDialog={setDialog}
        />
      )}

      {dialog?.kind === "import" ? (
        <KpiImportDialog
          year={year}
          years={years}
          onClose={close}
          onImported={(imported) => setSearch({ year: imported })}
        />
      ) : null}
      {dialog?.kind === "people" && query.data ? (
        <KpiPeopleDialog year={year} data={query.data} onClose={close} />
      ) : null}
    </div>
  );
}

function Plan({
  data,
  year,
  today,
  search,
  setSearch,
  canEdit,
  dialog,
  setDialog,
}: {
  data: KpisResponse;
  year: number;
  today: string;
  search: MarketingPlanSearch;
  setSearch: (patch: MarketingPlanSearch) => void;
  canEdit: boolean;
  dialog: DialogState;
  setDialog: (next: DialogState) => void;
}) {
  const List = useWideScreen() ? KpiTable : KpiCards;
  const [picOpen, setPicOpen] = useState(false);
  const text = search.kpi ?? "";
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const roots = useMemo(() => kpiTree(data.items, today), [data.items, today]);
  const all = useMemo(() => flattenKpis(roots), [roots]);
  const people = useMemo(() => kpiPeople(all), [all]);

  const toggle = useCallback((id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const open = useCallback(
    (id: string) => setDialog({ kind: "detail", id }),
    [setDialog],
  );
  const report = useCallback(
    (id: string, month: number) => setDialog({ kind: "result", id, month }),
    [setDialog],
  );

  const parents = all.filter((node) => node.children.length > 0);
  const categories = [...new Set(data.items.map((item) => item.category))];
  const check = all.filter(
    matches({ ...search, show: "check" }, text, today),
  ).length;
  const unlinked = people.filter((person) => !person.linked);
  const nested = !(
    search.level ||
    search.pic ||
    search.category ||
    search.show ||
    text.trim()
  );
  const resetFilters = () =>
    setSearch({
      level: undefined,
      kpi: undefined,
      pic: undefined,
      category: undefined,
      show: undefined,
    });
  const candidates =
    search.level === "main"
      ? roots
      : search.level === "child"
        ? all.filter((node) => !roots.includes(node))
        : all;
  const nodes = nested
    ? roots
    : candidates.filter(matches(search, text, today));
  function drill(level: "main" | "child", show?: MarketingFilter) {
    setSearch({
      level,
      show,
      pic: undefined,
      category: undefined,
      kpi: undefined,
    });
    document.getElementById("marketing-kpis")?.focus();
  }
  const due = all
    .flatMap((node) => {
      const [month] = unreportedMonths(node, today);
      return node.item.editable && month ? [{ item: node.item, month }] : [];
    })
    .sort((a, b) => a.month - b.month);
  const allOpen = parents.every((node) => expanded.has(node.item.id));
  const selected =
    dialog && "id" in dialog
      ? all.find((node) => node.item.id === dialog.id)
      : undefined;

  return (
    <>
      <Summary
        roots={roots}
        all={all}
        drill={drill}
        onPeople={() => setPicOpen(true)}
        people={people.length}
        {...{ year, today }}
      />
      {due[0] && (
        <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-xl bg-card p-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">
              Capaian yang Belum Dilaporkan
            </h2>
            <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {due[0].item.title} ({due[0].item.code})
            </p>
          </div>
          <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>button]:h-auto max-sm:[&>button]:w-full max-sm:[&>button]:whitespace-normal">
            {due.length > 1 && (
              <Button
                variant="ghost"
                onClick={() =>
                  setSearch({
                    show: "unreported",
                    pic: undefined,
                    kpi: undefined,
                    category: undefined,
                  })
                }
              >
                Lihat semua yang belum dilaporkan
              </Button>
            )}
            <Button
              onClick={() => {
                const first = due[0];
                if (first) report(first.item.id, first.month);
              }}
            >
              Isi capaian {MONTH_LABELS[due[0].month - 1]} {year}
            </Button>
          </div>
        </div>
      )}
      {canEdit && unlinked.length > 0 ? (
        <Alert>
          <AlertDescription>
            {unlinked.length === 1
              ? `${unlinked[0]?.name} belum terhubung ke akun.`
              : `${unlinked.length} PIC belum terhubung ke akun.`}
          </AlertDescription>
        </Alert>
      ) : null}
      <section
        aria-labelledby="marketing-kpis"
        className="flex min-w-0 flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="marketing-kpis"
            tabIndex={-1}
            className="scroll-mt-24 text-lg font-semibold control-focus"
          >
            Target dan Capaian Bulanan
          </h2>
          {nested && parents.length > 0 ? (
            <Button
              variant="ghost"
              className="px-2"
              aria-label={
                allOpen ? "Tutup semua turunan" : "Buka semua turunan"
              }
              onClick={() =>
                setExpanded(
                  new Set(allOpen ? [] : parents.map((node) => node.item.id)),
                )
              }
            >
              {allOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
              {allOpen ? "Tutup semua turunan" : "Buka semua turunan"}
            </Button>
          ) : null}
        </div>
        <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap max-sm:[&>button:last-child:nth-child(even)]:col-span-2">
          <Input
            type="search"
            placeholder="Cari nama, kode, atau tujuan KPI"
            aria-label="Cari KPI"
            className="col-span-2 min-w-0 sm:flex-1 sm:basis-64"
            value={text}
            onChange={(event) =>
              setSearch({ kpi: event.target.value || undefined })
            }
          />
          <Filter
            label="Tingkat KPI"
            all="Semua tingkat"
            value={search.level}
            onChange={(level) =>
              setSearch({ level: level as MarketingPlanSearch["level"] })
            }
            options={[
              { value: "main", label: "KPI Utama" },
              { value: "child", label: "KPI Turunan" },
            ]}
          />
          <Filter
            open={picOpen}
            onOpenChange={setPicOpen}
            label="PIC"
            all="Semua PIC"
            value={search.pic}
            onChange={(pic) => setSearch({ pic })}
            options={people.map((person) => ({
              value: person.key,
              label: `${person.name} (${person.rows.length})`,
            }))}
          />
          {categories.length > 1 ? (
            <Filter
              label="Kategori"
              all="Semua kategori"
              value={search.category}
              onChange={(category) => setSearch({ category })}
              options={categories.map((value) => ({ value, label: value }))}
            />
          ) : null}
          <Filter
            label="Status"
            all="Semua status"
            value={search.show}
            onChange={(show) => setSearch({ show: show as MarketingFilter })}
            options={MARKETING_FILTERS.map((value) => ({
              value,
              label: FILTER_LABELS[value],
            }))}
          />
          {check > 0 && search.show !== "check" ? (
            <Button
              variant="outline"
              className="col-span-2 border-border max-sm:px-2"
              onClick={() => setSearch({ show: "check" })}
            >
              <SearchCheck />
              Periksa {check} KPI
            </Button>
          ) : null}
        </div>
        {!nested && nodes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p role="status" className="text-muted-foreground">
              {nodes.length} KPI sesuai filter. Ringkasan tetap mencakup semua
              KPI utama.
            </p>
            <Button variant="outline" size="sm" onClick={resetFilters}>
              Reset filter
            </Button>
          </div>
        )}
        {nodes.length === 0 ? (
          <EmptyState
            title="Tidak ada KPI yang cocok"
            description="Coba kata kunci lain atau reset filter."
            action={
              <Button
                variant="outline"
                className="border-border"
                onClick={resetFilters}
              >
                Reset filter
              </Button>
            }
          />
        ) : (
          <List
            nodes={nodes}
            year={year}
            today={today}
            nested={nested}
            expanded={expanded}
            onToggle={toggle}
            onOpen={open}
            onReport={report}
          />
        )}
      </section>
      {selected && dialog?.kind === "detail" ? (
        <KpiDetailDialog
          key={selected.item.id}
          node={selected}
          onClose={() => setDialog(null)}
          onReport={report}
          onEdit={canEdit ? (id) => setDialog({ kind: "edit", id }) : null}
          onOpen={open}
        />
      ) : null}
      {selected && dialog?.kind === "result" ? (
        <KpiResultDialog
          key={`${selected.item.id}-${dialog.month}`}
          row={selected}
          month={dialog.month}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {selected && dialog?.kind === "edit" ? (
        <KpiEditor
          key={selected.item.id}
          item={selected.item}
          people={
            data.teams.find((team) => team.id === selected.item.tenant_id)
              ?.people ?? []
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
    </>
  );
}

function Filter({
  open,
  onOpenChange,
  label,
  all,
  value,
  options,
  onChange,
}: {
  label: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  all: string;
  value: string | undefined;
  options: readonly { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Select
      open={open}
      onOpenChange={onOpenChange}
      value={value ?? ALL}
      onValueChange={(next) => onChange(next === ALL ? undefined : next)}
    >
      <SelectTrigger
        className="w-full min-w-0 px-3 max-sm:px-2! sm:w-44"
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{all}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Summary({
  drill,
  onPeople,
  roots,
  all,
  people,
  year,
  today,
}: {
  drill: (level: "main" | "child", show?: MarketingFilter) => void;
  onPeople: () => void;
  roots: readonly KpiNode[];
  all: readonly KpiNode[];
  people: number;
  year: number;
  today: string;
}) {
  const counts = countStatuses(roots);
  const done = monthsDone(year, today);
  const achieved = counts.achieved / roots.length;
  return (
    <KpiStrip
      label={`Ringkasan KPI Marketing ${year}`}
      progress={achieved}
      items={[
        {
          label: "Pencapaian KPI Tahunan",
          onActivate: () => drill("main", "achieved"),
          value: `${counts.achieved} dari ${roots.length}`,
          detail: `${Math.round(achieved * 100)}% KPI utama mencapai target tahun ${year}.`,
        },
        {
          label: "KPI Turunan",
          onActivate: () => drill("child"),
          value: String(all.length - roots.length),
        },
        { label: "PIC", onActivate: onPeople, value: String(people) },
      ]}
    >
      <KpiStatusChart
        done={done}
        title="Status KPI Utama"
        year={year}
        counts={counts}
        onSelect={(status) => drill("main", status)}
      />
    </KpiStrip>
  );
}
