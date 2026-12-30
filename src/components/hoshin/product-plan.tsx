// Hoshin Plan: target per brand setahun, dipecah per bulan, dibandingkan dengan
// realisasi laporan DQ atau Close Won di RADAR. Target berlaku untuk seluruh
// perusahaan; Close Won mengikuti tim yang dipilih dan hak akses pengguna.

import { brandKey } from "@shared/brands";
import { todayJakarta } from "@shared/dates";
import { formatDealValue } from "@shared/format";
import {
  type HoshinRow,
  hoshinRows,
  hoshinTotals,
  monthsDone,
  sum,
} from "@shared/hoshin";
import type { TargetView } from "@shared/types";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Download,
  Ellipsis,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BarList } from "@/components/charts/bar-list";
import { SummarySkeleton } from "@/components/dashboard/dashboard-skeleton";
import { KpiStrip, MetricLink } from "@/components/dashboard/kpi-strip";
import { EmptyState } from "@/components/empty-state";
import { HoshinCards, HoshinTable } from "@/components/hoshin/hoshin-table";
import { ProductSyncDialog } from "@/components/hoshin/product-sync-dialog";
import { RateEditor } from "@/components/hoshin/rate-editor";
import { TargetEditor } from "@/components/hoshin/target-editor";
import { TargetImportDialog } from "@/components/hoshin/target-import-dialog";
import { IconAction } from "@/components/icon-action";
import { InfoHint } from "@/components/info-hint";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { toastApiError } from "@/lib/api-error";
import { PRODUCT_SORTS } from "@/lib/hoshin-filters";
import {
  formatCompactMoney,
  monthlyWonQueryOptions,
  targetsQueryOptions,
} from "@/lib/insights";

type Sort = (typeof PRODUCT_SORTS)[number];

export type ProductPlanSearch = {
  year?: number;
  currency?: "USD" | "IDR";
  source?: "report" | "won";
  sort?: Sort;
  brand?: string;
  columns?: "summary" | "monthly";
};

const SORT_LABELS: Record<Sort, string> = {
  tier: "Tier, lalu target",
  brand: "Nama brand",
  target: "Target terbesar",
  ratio: "Pencapaian terendah",
  gap: "Sisa target terbesar",
};

function compareRows(sort: Sort) {
  return (a: HoshinRow, b: HoshinRow): number => {
    switch (sort) {
      case "tier":
        return (a.item.tier ?? 9) - (b.item.tier ?? 9) || b.target - a.target;
      case "brand":
        return a.item.product_name.localeCompare(b.item.product_name, "id");
      case "target":
        return b.target - a.target;
      case "ratio":
        return (a.ratio ?? Infinity) - (b.ratio ?? Infinity);
      case "gap":
        return b.gap - a.gap;
    }
  };
}

/** Target per brand untuk seluruh perusahaan. */
export function ProductPlan({
  search,
  setSearch,
  canEdit,
  tabs,
}: {
  search: ProductPlanSearch;
  setSearch: (patch: ProductPlanSearch) => void;
  canEdit: boolean;
  /** Pilihan rencana lain, bila pengguna punya akses. */
  tabs: ReactNode;
}) {
  const today = todayJakarta();
  const thisYear = Number(today.slice(0, 4));
  const year = search.year ?? thisYear;
  const source = search.source ?? "report";
  const sort = search.sort ?? "tier";

  const wide = useWideScreen();
  const filter = search.brand ?? "";
  const [importing, setImporting] = useState(false);
  const [editor, setEditor] = useState<{ item: TargetView | null } | null>(
    null,
  );
  const [exporting, setExporting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Tahun tetangga dipakai untuk FY principal yang melewati Desember.
  const [previous, current, next] = useQueries({
    queries: [
      targetsQueryOptions(year - 1),
      targetsQueryOptions(year),
      targetsQueryOptions(year + 1),
    ],
  });
  const won = useQuery({
    ...monthlyWonQueryOptions(year),
    enabled: source === "won",
  });
  const queries = [previous, current, next, ...(source === "won" ? [won] : [])];
  const failed = queries.find((query) => query.isError);
  const loading = queries.some((query) => query.isPending);

  const items = current.data?.items ?? [];
  const rate = current.data?.usd_idr_rate ?? null;
  const currency =
    search.currency ??
    (items.length > 0 && items.every((item) => item.currency === "IDR")
      ? "IDR"
      : "USD");
  const availableRows = useMemo(
    () =>
      hoshinRows({
        year,
        itemsByYear: new Map([
          [year - 1, previous.data?.items ?? []],
          [year, current.data?.items ?? []],
          [year + 1, next.data?.items ?? []],
        ]),
        won: won.data?.items ?? [],
        source,
        currency,
        rate,
        today,
      }),
    [
      year,
      previous.data,
      current.data,
      next.data,
      won.data,
      source,
      currency,
      rate,
      today,
    ],
  );
  const term = brandKey(filter);
  const rows = availableRows
    .filter((row) =>
      [row.item.product_name, ...row.item.aliases].some((name) =>
        brandKey(name).includes(term),
      ),
    )
    .sort(compareRows(sort));

  const years = [
    ...new Set([thisYear - 1, thisYear, thisYear + 1, year]),
  ].sort();
  const done = monthsDone(year, today);
  const sourceLabel = source === "report" ? "Laporan DQ" : "Close Won RADAR";

  async function runExport() {
    setExporting(true);
    try {
      const { exportHoshin } = await import("@/lib/hoshin-export");
      await exportHoshin(rows, year, currency);
    } catch (error) {
      toastApiError(error);
    } finally {
      setExporting(false);
    }
  }

  const table = {
    rows,
    year,
    currency,
    sourceLabel,
    done,
    onEdit: canEdit ? (row: HoshinRow) => setEditor({ item: row.item }) : null,
  };

  return (
    <div className="@container/dashboard page-stack">
      <PageHeader
        title="Hoshin Plan"
        compactActions
        controls={
          <>
            {tabs}
            <div className="flex min-w-0 flex-wrap items-center gap-3 md:ml-auto md:justify-end md:gap-4">
              {!failed && !loading && items.length > 0 && (
                <div className="flex min-w-0 flex-wrap items-center gap-3 max-sm:w-full max-sm:[&>*:first-child]:w-full">
                  <SegmentedControl
                    label="Sumber Realisasi"
                    value={source}
                    onChange={(value) => setSearch({ source: value })}
                    options={[
                      { value: "report", label: "Laporan DQ" },
                      { value: "won", label: "Close Won RADAR" },
                    ]}
                  />
                  <SegmentedControl
                    label="Mata Uang"
                    value={currency}
                    onChange={(value) => setSearch({ currency: value })}
                    options={[
                      { value: "USD", label: "US$" },
                      { value: "IDR", label: "Rp" },
                    ]}
                  />
                  <InfoHint label="Cara menghitung realisasi">
                    {source === "won"
                      ? "Target mencakup seluruh perusahaan. Realisasi hanya mencakup deal Close Won yang bisa Anda lihat di tim terpilih. Nilai deal dibagi rata antarproduk."
                      : "Realisasi mengikuti Laporan DQ untuk tahun yang dipilih."}
                  </InfoHint>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3">
                {!failed && !loading && items.length > 0 && (
                  <RateEditor year={year} rate={rate} editable={canEdit} />
                )}
                <Select
                  value={String(year)}
                  onValueChange={(value) => setSearch({ year: Number(value) })}
                >
                  <SelectTrigger className="w-24" aria-label="Tahun Rencana">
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
              </div>
            </div>
          </>
        }
        actions={
          <>
            <DropdownMenu>
              <span role="status" className="sr-only">
                {exporting ? "Menyiapkan ekspor Excel…" : ""}
              </span>
              <DropdownMenuTrigger asChild>
                <IconAction
                  label="Tindakan Hoshin Plan"
                  aria-busy={exporting}
                  variant="outline"
                  className="border-border"
                >
                  {exporting ? (
                    <Loader2 className="motion-safe:animate-spin" />
                  ) : (
                    <Ellipsis className="size-5" />
                  )}
                </IconAction>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={
                    rows.length === 0 || loading || !!failed || exporting
                  }
                  onSelect={() => void runExport()}
                >
                  <Download />{" "}
                  {exporting ? "Menyiapkan Excel…" : "Ekspor ke Excel"}
                </DropdownMenuItem>
                {canEdit ? (
                  <>
                    <DropdownMenuItem onSelect={() => setImporting(true)}>
                      <FileUp /> Impor target
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={items.length === 0}
                      onSelect={() => setSyncing(true)}
                    >
                      <RefreshCw /> Samakan produk
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
            {canEdit ? (
              <IconAction
                label="Tambah brand"
                disabled={!current.data}
                onClick={() => setEditor({ item: null })}
              >
                <Plus className="size-5" />
              </IconAction>
            ) : null}
          </>
        }
      />

      {failed ? (
        <QueryError
          error={failed.error}
          onRetry={() => {
            for (const query of queries)
              if (query.isError) void query.refetch();
          }}
        />
      ) : loading ? (
        <LoadingBlock
          label={`Memuat target produk ${year}…`}
          className="gap-4 @min-[900px]/dashboard:gap-6"
        >
          <SummarySkeleton />
          <Skeleton className="h-96 rounded-xl" />
        </LoadingBlock>
      ) : items.length === 0 ? (
        <EmptyState
          title={`Belum ada target produk untuk ${year}`}
          description={
            canEdit
              ? "Impor target dari Excel atau tambahkan brand satu per satu."
              : "Hubungi admin untuk menambahkan target produk pada tahun yang dipilih."
          }
          action={
            canEdit ? (
              <Button variant="outline" onClick={() => setImporting(true)}>
                <FileUp />
                Impor target
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {filter && rows.length > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              Ringkasan {year} mencakup {rows.length} brand yang cocok dengan
              pencarian.
            </p>
          )}
          {rows.length > 0 && (
            <Summary
              source={source}
              onBrand={(brand) => {
                setSearch({ brand, columns: "monthly" });
              }}
              rows={rows}
              done={done}
              currency={currency}
              sourceLabel={sourceLabel}
              year={year}
            />
          )}
          <section
            aria-labelledby="brand-targets"
            className="flex min-w-0 flex-col gap-4"
          >
            <div className="flex items-center gap-1">
              <h2
                id="brand-targets"
                tabIndex={-1}
                className="scroll-mt-24 control-focus text-lg font-semibold"
              >
                Target dan Realisasi per Brand
              </h2>
              <InfoHint label="Dasar perhitungan per brand">
                Pencapaian dan sisa target menggunakan YTD Principal. Pada
                tampilan Per Bulan, realisasi ditampilkan di atas target.
              </InfoHint>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="search"
                placeholder="Cari nama atau alias brand"
                aria-label="Cari brand"
                className="min-w-0 flex-1 basis-56"
                value={filter}
                onChange={(event) =>
                  setSearch({ brand: event.target.value || undefined })
                }
              />
              <Select
                value={sort}
                onValueChange={(value) => setSearch({ sort: value as Sort })}
              >
                <SelectTrigger
                  className="w-full sm:w-56"
                  aria-label="Urutkan brand"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRODUCT_SORTS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {SORT_LABELS[option]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {wide ? (
                <SegmentedControl
                  label="Kolom Hoshin Plan"
                  value={search.columns ?? "summary"}
                  onChange={(columns) =>
                    setSearch({
                      columns: columns === "summary" ? undefined : columns,
                    })
                  }
                  options={[
                    { value: "summary", label: "Ringkasan" },
                    { value: "monthly", label: "Per Bulan" },
                  ]}
                />
              ) : null}
            </div>
            {rows.length === 0 ? (
              <EmptyState
                title={
                  filter
                    ? "Tidak ada brand yang cocok"
                    : `Belum ada target dalam ${currency}`
                }
                action={
                  filter ? (
                    <Button
                      variant="outline"
                      onClick={() => setSearch({ brand: undefined })}
                    >
                      Reset pencarian
                    </Button>
                  ) : undefined
                }
                description={
                  filter
                    ? "Coba kata kunci lain atau reset pencarian."
                    : canEdit
                      ? "Atur kurs untuk menampilkan target dalam mata uang lain."
                      : "Pilih mata uang lain atau hubungi admin untuk mengatur kurs."
                }
              />
            ) : wide ? (
              <HoshinTable {...table} monthly={search.columns === "monthly"} />
            ) : (
              <HoshinCards
                {...table}
                expandedBrand={
                  search.columns === "monthly" ? search.brand : undefined
                }
              />
            )}
          </section>
        </>
      )}

      {importing ? (
        <TargetImportDialog
          open
          onOpenChange={setImporting}
          year={year}
          years={years}
          onImported={(imported) => {
            setSearch({ year: imported });
            toast.info("Tambahkan brand dari rencana ini ke katalog tim?", {
              duration: 9000,
              action: {
                label: "Samakan produk",
                onClick: () => setSyncing(true),
              },
            });
          }}
        />
      ) : null}
      {syncing ? (
        <ProductSyncDialog year={year} onClose={() => setSyncing(false)} />
      ) : null}
      {editor ? (
        <TargetEditor
          key={editor.item?.id ?? "new"}
          open
          onOpenChange={() => setEditor(null)}
          item={editor.item}
          items={items}
          year={year}
          yearRate={rate}
        />
      ) : null}
    </div>
  );
}

function Summary({
  source,
  onBrand,
  rows,
  done,
  currency,
  sourceLabel,
  year,
}: {
  source: "report" | "won";
  onBrand: (brand: string) => void;
  rows: readonly HoshinRow[];
  done: number;
  currency: "IDR" | "USD";
  sourceLabel: string;
  year: number;
}) {
  const jump = useRef(false);
  const [detail, setDetail] = useState<
    "actual" | "target" | "gap" | number | null
  >(null);
  const period =
    typeof detail === "number" ? `Q${detail} ${year}` : String(year);
  const start = typeof detail === "number" ? (detail - 1) * 3 : 0;
  const end = typeof detail === "number" ? start + 3 : 12;
  const totals = hoshinTotals(rows);
  const money = (value: number) => formatCompactMoney(value, currency);
  const ratio = totals.target > 0 ? totals.actualTotal / totals.target : null;
  const rest = totals.target - totals.actualTotal;
  const quarters = [0, 3, 6, 9].map((start, index) => {
    const value = sum(totals.actualMonths.slice(start, start + 3));
    const target = sum(totals.targetMonths.slice(start, start + 3));
    const label = `Q${index + 1}`;
    return {
      key: label,
      renderRow: (content: ReactNode, className: string) => (
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-haspopup="dialog"
            className={className + " min-w-0 flex-1"}
            onClick={() => setDetail(index + 1)}
          >
            {content}
          </button>
          {source === "won" && (
            <MetricLink
              label={`Buka Close Won semua brand di Funnel untuk ${label} ${year}`}
              link={{
                to: "/funnel",
                search: {
                  funnel_status: "won",
                  closed_quarter: `${year}-${label}`,
                },
              }}
            />
          )}
        </div>
      ),
      label,
      value,
      target,
      note: target > 0 ? `target ${money(target)}` : "Belum ada target",
      text: money(value),
    };
  });
  return (
    <>
      <KpiStrip
        label={`Ringkasan Target Produk ${year}`}
        progress={ratio ?? undefined}
        items={[
          {
            label: "Realisasi Tahunan",
            onActivate: () => setDetail("actual"),
            value: money(totals.actualTotal),
            detail:
              ratio === null
                ? "Belum ada target tahunan."
                : `${Math.round(ratio * 100)}% dari target tahun ${year}`,
          },
          {
            label: "Target Tahunan",
            onActivate: () => setDetail("target"),
            value: ratio === null ? "—" : money(totals.target),
            detail:
              ratio === null
                ? undefined
                : `Rata-rata ${money(totals.target / 12)} per bulan`,
          },
          {
            onActivate: () => setDetail("gap"),
            label: ratio !== null && rest < 0 ? "Surplus" : "Sisa Target",
            value: ratio === null ? "—" : money(Math.abs(rest)),
            detail:
              done < 12 && rest > 0
                ? `${money(rest / (12 - done))} per bulan`
                : undefined,
          },
        ]}
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Realisasi per Kuartal</h2>
            {source === "won" && (
              <Link
                to="/funnel"
                search={{ report_filter: year + ":close_won" }}
                className="control-focus rounded-md text-sm font-medium text-link hover:underline"
              >
                Buka Close Won {year} untuk semua brand
              </Link>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>
              {sourceLabel} {year}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="h-2 w-4 rounded-r bg-[var(--viz-seq)]"
              />
              Realisasi
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="h-4 w-0.5 rounded-sm bg-foreground"
              />
              Target
            </span>
          </div>
        </div>
        <BarList
          className="my-auto"
          label={`Realisasi dan target per kuartal untuk ${year}`}
          items={quarters}
        />
      </KpiStrip>
      <Sheet
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <SheetContent
          className="w-full gap-0 overflow-y-auto sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            if (jump.current) {
              event.preventDefault();
              jump.current = false;
              document.getElementById("brand-targets")?.focus();
            }
          }}
        >
          <SheetHeader className="panel-cover">
            <SheetTitle>
              {detail === "target"
                ? "Target"
                : detail === "gap"
                  ? "Selisih Target"
                  : "Realisasi"}{" "}
              per Brand
            </SheetTitle>
            <SheetDescription>
              {sourceLabel} {period} ({currency})
            </SheetDescription>
          </SheetHeader>
          <ul className="space-y-1 p-4 sm:px-6 sm:pb-6">
            {detail !== null &&
              rows
                .map((row) => {
                  const actual = sum(row.actualMonths.slice(start, end));
                  const target =
                    typeof detail === "number"
                      ? sum(row.targetMonths.slice(start, end))
                      : row.target;
                  const gap = target - actual;
                  return {
                    row,
                    actual,
                    target,
                    gap,
                    rank:
                      detail === "target"
                        ? target
                        : detail === "gap"
                          ? rest < 0
                            ? -gap
                            : gap
                          : actual,
                  };
                })
                .sort((a, b) => b.rank - a.rank)
                .map(({ row, actual, target, gap }) => (
                  <li key={row.item.id}>
                    <button
                      type="button"
                      className="radar-action-row -mx-2 w-[calc(100%+1rem)] p-2 text-left text-sm"
                      onClick={() => {
                        jump.current = true;
                        onBrand(row.item.product_name);
                        setDetail(null);
                      }}
                    >
                      <span className="block font-semibold text-link [overflow-wrap:anywhere]">
                        {row.item.product_name}
                        {row.item.currency !== currency
                          ? ` (target asli ${row.item.currency})`
                          : null}
                      </span>
                      {(
                        [
                          ["Realisasi", actual],
                          ["Target", target],
                          [gap < 0 ? "Surplus" : "Sisa Target", Math.abs(gap)],
                        ] as const
                      ).map(([label, value]) => (
                        <span
                          key={label}
                          className="mt-1 flex flex-wrap justify-between gap-x-3 tabular-nums"
                        >
                          <span className="text-muted-foreground">{label}</span>
                          {formatDealValue(Math.round(value), currency)}
                        </span>
                      ))}
                      <span className="mt-1 block text-xs font-medium text-link">
                        Lihat rincian bulanan
                      </span>
                    </button>
                  </li>
                ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
