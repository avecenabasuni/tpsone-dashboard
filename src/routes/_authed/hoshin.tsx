// Hoshin Plan: target per brand setahun, dipecah per bulan, dibandingkan dengan
// realisasi laporan DQ atau Close Won di RADAR. Target berlaku untuk seluruh
// perusahaan; Close Won mengikuti tim yang dipilih dan hak akses pengguna.
import { brandKey } from "@shared/brands";
import { todayJakarta } from "@shared/dates";
import {
  type HoshinRow,
  hoshinRows,
  hoshinTotals,
  monthsDone,
  sum,
} from "@shared/hoshin";
import type { TargetView } from "@shared/types";
import { useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileUp, Plus, RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { EmptyState } from "@/components/empty-state";
import { HoshinCards, HoshinTable } from "@/components/hoshin/hoshin-table";
import { ProductSyncDialog } from "@/components/hoshin/product-sync-dialog";
import { RateEditor } from "@/components/hoshin/rate-editor";
import { TargetEditor } from "@/components/hoshin/target-editor";
import { TargetImportDialog } from "@/components/hoshin/target-import-dialog";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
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

const SORTS = ["tier", "brand", "target", "ratio", "gap"] as const;
type Sort = (typeof SORTS)[number];

const SORT_LABELS: Record<Sort, string> = {
  tier: "Tier, lalu target",
  brand: "Nama brand",
  target: "Target terbesar",
  ratio: "Pencapaian terendah",
  gap: "Gap terbesar",
};

const searchSchema = z.object({
  year: z.coerce.number().int().min(2021).max(2099).optional().catch(undefined),
  currency: z.enum(["USD", "IDR"]).optional().catch(undefined),
  source: z.enum(["report", "won"]).optional().catch(undefined),
  sort: z.enum(SORTS).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/hoshin")({
  validateSearch: searchSchema,
  component: HoshinPage,
});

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

function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-5">
      <span className="text-[13px] text-muted-foreground leading-tight">
        {label}
      </span>
      <span className="truncate font-light text-[28px] tabular-nums leading-none tracking-tight">
        {value}
      </span>
      <span className="text-muted-foreground text-xs">{note}</span>
    </div>
  );
}

function HoshinPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const today = todayJakarta();
  const thisYear = Number(today.slice(0, 4));
  const year = search.year ?? thisYear;
  const source = search.source ?? "report";
  const sort = search.sort ?? "tier";
  const canEdit = me.permissions.manageSettings;

  const List = useWideScreen() ? HoshinTable : HoshinCards;
  const [filter, setFilter] = useState("");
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
  const setSearch = (patch: Partial<z.output<typeof searchSchema>>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });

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
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Target perusahaan"
        title="Hoshin Plan"
        description="Target dan realisasi per brand, bulan demi bulan."
        actions={
          <>
            <Select
              value={String(year)}
              onValueChange={(value) => setSearch({ year: Number(value) })}
            >
              <SelectTrigger className="w-28" aria-label="Tahun target">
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
            <Button
              variant="outline"
              className="border-border"
              disabled={rows.length === 0 || loading || exporting}
              onClick={() => void runExport()}
            >
              <Download />
              {exporting ? "Menyiapkan..." : "Export Excel"}
            </Button>
            {canEdit ? (
              <>
                <Button
                  variant="outline"
                  className="border-border"
                  onClick={() => setImporting(true)}
                >
                  <FileUp />
                  Import
                </Button>
                <Button
                  variant="outline"
                  className="border-border"
                  disabled={items.length === 0}
                  onClick={() => setSyncing(true)}
                >
                  <RefreshCw />
                  Samakan produk
                </Button>
                <Button
                  disabled={!current.data}
                  onClick={() => setEditor({ item: null })}
                >
                  <Plus />
                  Tambah brand
                </Button>
              </>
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
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {["target", "actual", "running", "gap"].map((key) => (
              <Skeleton key={key} className="h-32 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </>
      ) : items.length === 0 ? (
        <EmptyState
          title={`Belum ada target ${year}`}
          description={
            canEdit
              ? "Import workbook quota atau Hoshin Plan, atau tambahkan brand satu per satu."
              : "Admin belum mengisi target untuk tahun ini."
          }
          action={
            canEdit ? (
              <Button onClick={() => setImporting(true)}>
                <FileUp />
                Import target
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Summary
            rows={rows}
            year={year}
            done={done}
            currency={currency}
            sourceLabel={sourceLabel}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Input
              type="search"
              placeholder="Cari brand"
              aria-label="Cari brand"
              className="w-full sm:w-56"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
            <Select
              value={sort}
              onValueChange={(value) => setSearch({ sort: value as Sort })}
            >
              <SelectTrigger className="w-52" aria-label="Urutkan">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORTS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {SORT_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <SegmentedControl
              label="Sumber realisasi"
              value={source}
              onChange={(value) => setSearch({ source: value })}
              options={[
                { value: "report", label: "Laporan DQ" },
                { value: "won", label: "Close Won RADAR" },
              ]}
            />
            <SegmentedControl
              label="Mata uang"
              value={currency}
              onChange={(value) => setSearch({ currency: value })}
              options={[
                { value: "USD", label: "US$" },
                { value: "IDR", label: "Rp" },
              ]}
            />
            <div className="sm:ml-auto">
              <RateEditor year={year} rate={rate} editable={canEdit} />
            </div>
          </div>
          {rows.length === 0 ? (
            <EmptyState
              title="Tidak ada brand yang cocok"
              description={
                filter
                  ? "Ubah kata pencarian."
                  : `Tidak ada target dalam ${currency}. Isi kurs supaya mata uang lain ikut dihitung.`
              }
            />
          ) : (
            <List {...table} />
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
  year,
  done,
  currency,
  sourceLabel,
}: {
  rows: readonly HoshinRow[];
  year: number;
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
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Tile
        label={`Target ${year}`}
        value={money(totals.target)}
        note={`${rows.length} brand, rata-rata ${money(totals.target / 12)} per bulan`}
      />
      <Tile
        label={`Realisasi (${sourceLabel})`}
        value={money(totals.actualTotal)}
        note={`${share}% dari target setahun`}
      />
      <Tile
        label="Target sampai bulan lalu"
        value={money(running)}
        note={
          done === 0
            ? "Belum ada bulan yang selesai"
            : actual >= running
              ? `Realisasi lebih ${money(actual - running)}`
              : `Realisasi kurang ${money(running - actual)}`
        }
      />
      <Tile
        label={rest >= 0 ? "Sisa ke target" : "Lebih dari target"}
        value={money(Math.abs(rest))}
        note={
          done < 12 && rest > 0
            ? `Perlu ${money(rest / (12 - done))} per bulan untuk ${12 - done} bulan`
            : "Dibanding target setahun"
        }
      />
    </div>
  );
}
