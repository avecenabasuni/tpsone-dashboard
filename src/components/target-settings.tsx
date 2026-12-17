// Settings > Target (admin): target per produk/principal untuk seluruh
// perusahaan, per tahun dan mata uang, dipecah per kuartal. Total tahunan
// dihitung otomatis. Bisa diisi langsung atau diimpor dari XLSX/CSV.
import { formatDealValue } from "@shared/format";
import type { DealCurrency } from "@shared/schemas/project";
import {
  parseTargetTable,
  TARGET_IMPORT_HEADERS,
  type TargetImportRow,
} from "@shared/target-import";
import type { ProductTargetView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp, Plus, Trash2 } from "lucide-react";
import Papa from "papaparse";
import { useId, useRef, useState } from "react";
import { readSheet } from "read-excel-file/browser";
import { toast } from "sonner";
import writeXlsxFile from "write-excel-file/browser";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { MoneyInput } from "@/components/money-input";
import { QueryError } from "@/components/query-error";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { downloadBlob } from "@/lib/chart-export";
import { targetsQueryOptions } from "@/lib/insights";
import { productsQueryOptions } from "@/lib/master-data";
import { queryKeys } from "@/lib/query-keys";

const QUARTERS = ["q1", "q2", "q3", "q4"] as const;
type Quarter = (typeof QUARTERS)[number];
type Draft = {
  product_name: string;
  currency: DealCurrency;
} & Record<Quarter, number>;

const EMPTY: Draft = {
  product_name: "",
  currency: "IDR",
  q1: 0,
  q2: 0,
  q3: 0,
  q4: 0,
};

function totalOf(row: Record<Quarter, number>): number {
  return row.q1 + row.q2 + row.q3 + row.q4;
}

function useSaveTarget(year: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (draft: Draft) =>
      unwrap(api.api.targets.$put({ json: { ...draft, year } })),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.targets(year) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
      ]);
    },
  });
}

export function TargetSettings() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const query = useQuery(targetsQueryOptions(year));
  const years = [thisYear - 1, thisYear, thisYear + 1];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h2 className="font-medium text-lg">Target per produk</h2>
          <p className="text-muted-foreground text-sm">
            Target tahunan seluruh perusahaan per produk/principal, dipecah per
            kuartal. Pencapaian dihitung dari Close Won semua tim; produk dengan
            nama sama di tim mana pun masuk ke target yang sama.
          </p>
        </div>
        <Select
          value={String(year)}
          onValueChange={(value) => setYear(Number(value))}
        >
          <SelectTrigger className="w-32" aria-label="Tahun">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {years.map((y) => (
              <SelectItem key={y} value={String(y)}>
                FY{y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {query.isPending ? (
        <Skeleton className="h-64 rounded-3xl" />
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <TargetTable year={year} items={query.data.items} />
      )}
      <TargetImport year={year} />
    </div>
  );
}

function TargetTable({
  year,
  items,
}: {
  year: number;
  items: ProductTargetView[];
}) {
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState<ProductTargetView | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.api.targets[":id"].$delete({ param: { id } })),
    onSuccess: async () => {
      toast.success("Target dihapus.");
      setDeleting(null);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.targets(year),
      });
    },
    onError: (error) => {
      setDeleting(null);
      toastApiError(error);
    },
  });

  const totals = (currency: DealCurrency) =>
    items
      .filter((item) => item.currency === currency)
      .reduce(
        (sum, item) => ({
          q1: sum.q1 + item.q1,
          q2: sum.q2 + item.q2,
          q3: sum.q3 + item.q3,
          q4: sum.q4 + item.q4,
        }),
        { q1: 0, q2: 0, q3: 0, q4: 0 },
      );

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-3xl bg-card p-2">
        <Table className="min-w-[56rem]">
          <TableHeader>
            <TableRow>
              <TableHead className="w-56">Produk</TableHead>
              <TableHead className="w-24">Mata uang</TableHead>
              {QUARTERS.map((q) => (
                <TableHead key={q} className="text-right">
                  {q.toUpperCase()}
                </TableHead>
              ))}
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="w-28">
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}>
                  <EmptyState
                    title={`Belum ada target FY${year}`}
                    description="Tambahkan baris di bawah atau impor dari file XLSX/CSV."
                  />
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => (
                <TargetRow
                  key={item.id}
                  year={year}
                  item={item}
                  onDelete={() => setDeleting(item)}
                />
              ))
            )}
            <AddTargetRow year={year} />
            {(["IDR", "USD"] as const).map((currency) => {
              if (!items.some((item) => item.currency === currency)) {
                return null;
              }
              const sum = totals(currency);
              return (
                <TableRow key={currency} className="font-medium">
                  <TableCell>
                    Total {currency === "IDR" ? "Rupiah" : "USD"}
                  </TableCell>
                  <TableCell>{currency}</TableCell>
                  {QUARTERS.map((q) => (
                    <TableCell key={q} className="text-right tabular-nums">
                      {formatDealValue(sum[q], currency)}
                    </TableCell>
                  ))}
                  <TableCell className="text-right tabular-nums">
                    {formatDealValue(totalOf(sum), currency)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setDeleting(null);
        }}
        title={`Hapus target ${deleting?.product_name ?? ""} FY${year}?`}
        description="Target kuartal produk ini untuk tahun dan mata uang tersebut dihapus."
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id);
        }}
      />
    </div>
  );
}

function QuarterInputs({
  draft,
  onChange,
  label,
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
  label: string;
}) {
  const id = useId();
  return (
    <>
      {QUARTERS.map((q) => (
        <TableCell key={q} className="min-w-36">
          <label htmlFor={`${id}-${q}`} className="sr-only">
            {label} {q.toUpperCase()}
          </label>
          <MoneyInput
            id={`${id}-${q}`}
            value={draft[q]}
            currency={draft.currency}
            onChange={(value) => onChange({ ...draft, [q]: value ?? 0 })}
          />
        </TableCell>
      ))}
    </>
  );
}

function TargetRow({
  year,
  item,
  onDelete,
}: {
  year: number;
  item: ProductTargetView;
  onDelete: () => void;
}) {
  const original: Draft = {
    product_name: item.product_name,
    currency: item.currency,
    q1: item.q1,
    q2: item.q2,
    q3: item.q3,
    q4: item.q4,
  };
  const [draft, setDraft] = useState<Draft>(original);
  const save = useSaveTarget(year);
  const dirty = QUARTERS.some((q) => draft[q] !== original[q]);
  return (
    <TableRow>
      <TableCell className="font-medium">{item.product_name}</TableCell>
      <TableCell>{item.currency}</TableCell>
      <QuarterInputs
        draft={draft}
        onChange={setDraft}
        label={`Target ${item.product_name}`}
      />
      <TableCell className="text-right tabular-nums">
        {formatDealValue(totalOf(draft), item.currency)}
      </TableCell>
      <TableCell>
        <div className="flex justify-end gap-1">
          {dirty ? (
            <Button
              size="sm"
              disabled={save.isPending}
              onClick={() =>
                save.mutate(draft, {
                  onSuccess: () => toast.success("Target disimpan."),
                  onError: toastApiError,
                })
              }
            >
              {save.isPending ? "Menyimpan..." : "Simpan"}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-destructive hover:text-destructive"
            aria-label={`Hapus target ${item.product_name} ${item.currency}`}
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function AddTargetRow({ year }: { year: number }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const save = useSaveTarget(year);
  const listId = useId();
  // Saran nama dari katalog tim yang dipilih; nama lain tetap boleh.
  const { data: products = [] } = useQuery(productsQueryOptions(true));
  const names = [...new Set(products.map((p) => p.name))];
  const ready = draft.product_name.trim() !== "";
  return (
    <TableRow className="bg-muted/30">
      <TableCell>
        <Input
          list={listId}
          placeholder="Produk baru"
          aria-label="Produk target baru"
          value={draft.product_name}
          maxLength={80}
          onChange={(event) =>
            setDraft({ ...draft, product_name: event.target.value })
          }
        />
        <datalist id={listId}>
          {names.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </TableCell>
      <TableCell>
        <Select
          value={draft.currency}
          onValueChange={(value) =>
            setDraft({ ...draft, currency: value as DealCurrency })
          }
        >
          <SelectTrigger aria-label="Mata uang target baru">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="IDR">IDR</SelectItem>
            <SelectItem value="USD">USD</SelectItem>
          </SelectContent>
        </Select>
      </TableCell>
      <QuarterInputs draft={draft} onChange={setDraft} label="Target baru" />
      <TableCell className="text-right tabular-nums">
        {formatDealValue(totalOf(draft), draft.currency)}
      </TableCell>
      <TableCell>
        <Button
          size="sm"
          disabled={!ready || save.isPending}
          onClick={() =>
            save.mutate(draft, {
              onSuccess: () => {
                toast.success(`Target ${draft.product_name} disimpan.`);
                setDraft(EMPTY);
              },
              onError: toastApiError,
            })
          }
        >
          <Plus />
          Tambah
        </Button>
      </TableCell>
    </TableRow>
  );
}

async function readTable(file: File): Promise<unknown[][]> {
  if (file.size > 2 * 1024 * 1024) throw new Error("File lebih dari 2 MB.");
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const text = await file.text();
    return Papa.parse<string[]>(text.replace(/^﻿/, ""), {
      skipEmptyLines: "greedy",
    }).data;
  }
  if (name.endsWith(".xlsx")) {
    return (await readSheet(file, { worker: false })) as unknown[][];
  }
  throw new Error("Format file harus .xlsx atau .csv.");
}

function TargetImport({ year }: { year: number }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useSaveTarget(year);
  const [busy, setBusy] = useState(false);

  async function importFile(file: File) {
    setBusy(true);
    try {
      const { rows, errors } = parseTargetTable(await readTable(file));
      let saved = 0;
      const failed: string[] = errors.map((e) =>
        e.line > 0 ? `Baris ${e.line}: ${e.message}` : e.message,
      );
      for (const row of rows as TargetImportRow[]) {
        try {
          await save.mutateAsync(row);
          saved += 1;
        } catch {
          failed.push(`Baris ${row.line}: gagal disimpan.`);
        }
      }
      if (saved > 0) toast.success(`${saved} target FY${year} disimpan.`);
      if (failed.length > 0) {
        toast.error(failed.slice(0, 4).join(" "), { duration: 10_000 });
      }
    } catch (error) {
      toastApiError(error);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function downloadTemplate(format: "xlsx" | "csv") {
    const example = [
      "Fortinet",
      "IDR",
      2500000000,
      3000000000,
      3000000000,
      4000000000,
    ];
    if (format === "csv") {
      const csv = `﻿${Papa.unparse([[...TARGET_IMPORT_HEADERS], example])}\r\n`;
      downloadBlob(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
        `template-target-FY${year}.csv`,
      );
      return;
    }
    await writeXlsxFile(
      [
        {
          sheet: "Target",
          data: [
            TARGET_IMPORT_HEADERS.map((value) => ({
              value,
              fontWeight: "bold" as const,
            })),
            example.map((value) =>
              typeof value === "number"
                ? { type: Number, value }
                : { type: String, value },
            ),
          ],
          columns: TARGET_IMPORT_HEADERS.map(() => ({ width: 18 })),
        },
      ],
      { worker: false },
    ).toFile(`template-target-FY${year}.xlsx`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.csv"
        className="sr-only"
        aria-label="Pilih file target"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importFile(file);
        }}
      />
      <Button
        variant="outline"
        className="border-border"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        <FileUp />
        {busy ? "Mengimpor..." : "Impor XLSX/CSV"}
      </Button>
      <Button variant="ghost" onClick={() => void downloadTemplate("xlsx")}>
        <Download />
        Template XLSX
      </Button>
      <Button variant="ghost" onClick={() => void downloadTemplate("csv")}>
        <Download />
        Template CSV
      </Button>
      <span className="text-muted-foreground text-xs">
        Kolom: Produk, Mata uang, Q1, Q2, Q3, Q4. Baris dengan produk dan mata
        uang yang sama menggantikan target lama.
      </span>
    </div>
  );
}
