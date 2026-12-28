// Hoshin Plan: target per brand setahun, dipecah per bulan, dibandingkan dengan
// realisasi laporan DQ atau Close Won di RADAR. Target berlaku untuk seluruh
// perusahaan; Close Won mengikuti tim yang dipilih dan hak akses pengguna.
import { brandKey } from "@shared/brands";
import { todayJakarta } from "@shared/dates";
import {
  type HoshinRow,
  hoshinRows,
  hoshinTotals,
  MONTH_LABELS,
  monthsDone,
  sum,
} from "@shared/hoshin";
import type { TargetView } from "@shared/types";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  Download,
  Ellipsis,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { HoshinCards, HoshinTable } from "@/components/hoshin/hoshin-table";
import { ProductSyncDialog } from "@/components/hoshin/product-sync-dialog";
import { RateEditor } from "@/components/hoshin/rate-editor";
import { PlanSummary, StatTile } from "@/components/hoshin/stat-tile";
import { TargetEditor } from "@/components/hoshin/target-editor";
import { TargetImportDialog } from "@/components/hoshin/target-import-dialog";
import { IconAction } from "@/components/icon-action";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { toastApiError } from "@/lib/api-error";
import {
  formatCompactMoney,
  monthlyWonQueryOptions,
  targetsQueryOptions,
} from "@/lib/insights";

export const PRODUCT_SORTS = [
  "tier",
  "brand",
  "target",
  "ratio",
  "gap",
] as const;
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
  brand: "Nama Brand",
  target: "Target terbesar",
  ratio: "Pencapaian terendah",
  gap: "Gap Terbesar",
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
  const rows = hoshinRows({
    year,
    itemsByYear: new Map([
      [year - 1, previous.data?.items ?? []],
      [year, items],
      [year + 1, next.data?.items ?? []],
    ]),
    won: won.data?.items ?? [],
    source,
    currency,
    rate,
    today,
  })
    .filter((row) =>
      [row.item.product_name, ...row.item.aliases].some((name) =>
        brandKey(name).includes(brandKey(filter)),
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
    <div className="page-stack">
      <PageHeader
        title="Hoshin Plan"
        controls={
          <>
            {tabs}
            <Select
              value={String(year)}
              onValueChange={(value) => setSearch({ year: Number(value) })}
            >
              <SelectTrigger className="ml-auto w-24" aria-label="Tahun Target">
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
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconAction
                  label="Tindakan Hoshin Plan"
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
                  disabled={rows.length === 0 || loading || exporting}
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
        <>
          <Skeleton className="h-52 rounded-xl lg:h-32" />
          <Skeleton className="h-96 rounded-xl" />
        </>
      ) : items.length === 0 ? (
        <EmptyState
          title={`Belum ada target ${year}`}
          description={
            canEdit
              ? "Impor target dari Excel atau tambahkan brand satu per satu."
              : "Admin belum mengisi target untuk tahun ini."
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
          <div className="flex flex-wrap items-center gap-2">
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
            <div className="lg:ml-auto">
              <RateEditor year={year} rate={rate} editable={canEdit} />
            </div>
          </div>
          {filter && rows.length > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              Ringkasan {year} mencakup {rows.length} brand yang cocok dengan
              pencarian.
            </p>
          )}
          {rows.length > 0 && (
            <Summary
              rows={rows}
              done={done}
              currency={currency}
              sourceLabel={sourceLabel}
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              placeholder="Cari brand"
              aria-label="Cari brand"
              className="min-w-0 flex-1 basis-32"
              value={filter}
              onChange={(event) =>
                setSearch({ brand: event.target.value || undefined })
              }
            />
            <Select
              value={sort}
              onValueChange={(value) => setSearch({ sort: value as Sort })}
            >
              <SelectTrigger className="w-[49%] sm:w-48" aria-label="Urutkan">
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
              title="Tidak ada brand yang cocok"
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
                  ? "Ubah kata pencarian."
                  : `Tidak ada target dalam ${currency}. Isi kurs supaya mata uang lain ikut dihitung.`
              }
            />
          ) : wide ? (
            <HoshinTable {...table} monthly={search.columns === "monthly"} />
          ) : (
            <HoshinCards {...table} />
          )}
          {source === "won" ? (
            <p className="text-muted-foreground text-xs">
              Close Won dihitung dari tim yang sedang dipilih dan deal yang bisa
              Anda lihat. Deal dengan beberapa produk dibagi rata.
            </p>
          ) : null}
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
            toast.info("Jadikan brand target sebagai produk tim?", {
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
  rows,
  done,
  currency,
  sourceLabel,
}: {
  rows: readonly HoshinRow[];
  done: number;
  currency: "IDR" | "USD";
  sourceLabel: string;
}) {
  const totals = hoshinTotals(rows);
  const money = (value: number) => formatCompactMoney(value, currency);
  const running = sum(totals.targetMonths.slice(0, done));
  const actual = sum(totals.actualMonths.slice(0, done));
  const share =
    totals.target > 0
      ? Math.round((totals.actualTotal / totals.target) * 100)
      : 0;
  const rest = totals.target - totals.actualTotal;
  return (
    <PlanSummary>
      <StatTile
        label="Target Tahun Kalender"
        value={money(totals.target)}
        note={`Rata-rata ${money(totals.target / 12)} per bulan`}
      />
      <StatTile
        label={`Realisasi ${sourceLabel}`}
        value={money(totals.actualTotal)}
        note={totals.target > 0 ? `${share}% dari target` : null}
      />
      <StatTile
        label={
          done === 0
            ? "Target Berjalan"
            : `Target sampai ${MONTH_LABELS[done - 1]}`
        }
        value={money(running)}
        note={
          done === 0
            ? "Belum ada bulan yang selesai"
            : actual === running
              ? "Realisasi sesuai target"
              : actual > running
                ? `Realisasi lebih ${money(actual - running)}`
                : `Realisasi kurang ${money(running - actual)}`
        }
      />
      <StatTile
        label={rest >= 0 ? "Sisa ke Target" : "Surplus"}
        value={money(Math.abs(rest))}
        note={
          done < 12 && rest > 0
            ? `${money(rest / (12 - done))} per bulan`
            : null
        }
      />
    </PlanSummary>
  );
}
