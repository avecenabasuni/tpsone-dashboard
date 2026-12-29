// Import target: pilih file, periksa perubahan per brand, lalu simpan sekaligus.
import { formatDealValue, formatNumber } from "@shared/format";
import { sum } from "@shared/hoshin";
import {
  planTargetImport,
  TARGET_IMPORT_HEADERS,
  type TargetFile,
  type TargetImportChange,
} from "@shared/target-import";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { errorMessage, toastApiError, unwrap } from "@/lib/api-error";
import { targetsQueryOptions } from "@/lib/insights";
import { queryKeys } from "@/lib/query-keys";
import { readTargetFile } from "@/lib/target-file";

const KIND_LABELS: Record<TargetFile["kind"], string> = {
  quota: "Kuota Tahunan per Produk",
  hoshin: "Hoshin Plan (realisasi per bulan)",
  quarters: "Tabel Target per Kuartal",
};

const STATUS: Record<
  TargetImportChange["status"],
  { label: string; className: string }
> = {
  new: { label: "Baru", className: "border-positive/40 bg-positive/10" },
  changed: { label: "Berubah", className: "border-chart-1/40 bg-chart-1/10" },
  same: { label: "Sama", className: "text-muted-foreground" },
};

export function TargetImportDialog({
  open,
  onOpenChange,
  year,
  years,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  year: number;
  years: readonly number[];
  onImported: (year: number) => void;
}) {
  const inputId = useId();
  const [reading, setReading] = useState(false);
  const [file, setFile] = useState<TargetFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [targetYear, setTargetYear] = useState(year);

  async function pick(selected: File | undefined) {
    setFile(null);
    setFileError(null);
    if (!selected) return;
    setReading(true);
    try {
      const parsed = await readTargetFile(selected);
      if (parsed.rows.length === 0) {
        setFileError(
          parsed.errors[0] ?? "Tidak ada target yang terbaca di file ini.",
        );
        return;
      }
      setFile(parsed);
      setTargetYear(parsed.year ?? year);
    } catch (error) {
      setFileError(errorMessage(error));
    } finally {
      setReading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Impor target</DialogTitle>
          <DialogDescription>
            Pilih file kuota dengan lembar kerja "Quota Division", file Hoshin
            Plan, atau tabel dengan kolom {TARGET_IMPORT_HEADERS.join(", ")}.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={inputId}>File XLSX atau CSV</Label>
          <Input
            id={inputId}
            type="file"
            disabled={reading}
            aria-busy={reading}
            aria-invalid={!!fileError}
            aria-describedby={fileError ? `${inputId}-error` : undefined}
            accept=".xlsx,.csv"
            onChange={(event) => void pick(event.target.files?.[0])}
          />
        </div>
        {reading && (
          <p role="status" className="text-muted-foreground text-sm">
            Membaca file target…
          </p>
        )}
        {fileError ? (
          <Alert id={`${inputId}-error`} variant="destructive">
            <AlertDescription>{fileError}</AlertDescription>
          </Alert>
        ) : null}
        {file ? (
          <ImportReview
            file={file}
            year={targetYear}
            years={[...new Set([...years, targetYear])].sort()}
            onYearChange={setTargetYear}
            onImported={() => {
              onImported(targetYear);
              onOpenChange(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ImportReview({
  file,
  year,
  years,
  onYearChange,
  onImported,
}: {
  file: TargetFile;
  year: number;
  years: readonly number[];
  onYearChange: (year: number) => void;
  onImported: () => void;
}) {
  const yearId = useId();
  const queryClient = useQueryClient();
  const stored = useQuery(targetsQueryOptions(year));
  const save = useMutation({
    mutationFn: (changes: TargetImportChange[]) =>
      unwrap(
        api.api.targets.import.$post({
          json: {
            year,
            usd_idr_rate: file.usd_idr_rate,
            rows: changes.map((change) => change.row),
          },
        }),
      ),
    onSuccess: async (result) => {
      toast.success(
        `${result.saved} target untuk tahun ${result.year} berhasil disimpan.`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.targets(year) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
      ]);
      onImported();
    },
    onError: toastApiError,
  });

  if (stored.isPending)
    return (
      <LoadingBlock label="Memuat target pembanding…">
        <Skeleton className="h-64 rounded-xl" />
      </LoadingBlock>
    );
  if (stored.isError) {
    return (
      <QueryError error={stored.error} onRetry={() => void stored.refetch()} />
    );
  }
  const changes = planTargetImport(file, stored.data.items, year);
  const pending = changes.filter((change) => change.status !== "same");
  const hasActuals = changes.some((change) => change.row.actuals);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="flex items-center gap-2 font-semibold">
            <FileSpreadsheet className="size-4" aria-hidden="true" />
            {KIND_LABELS[file.kind]}
          </span>
          <span className="text-muted-foreground">
            {changes.length} brand
            {file.usd_idr_rate
              ? ` dengan kurs Rp${formatNumber(file.usd_idr_rate)} per USD`
              : ""}
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={yearId}>Tahun Rencana</Label>
          <Select
            value={String(year)}
            onValueChange={(value) => onYearChange(Number(value))}
          >
            <SelectTrigger id={yearId} className="w-32">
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
      {file.errors.length > 0 ? (
        <Alert>
          <AlertDescription>
            <span>{file.errors.length} baris dilewati.</span>
            <ul className="list-disc pl-4">
              {file.errors.slice(0, 5).map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="table-surface max-h-[45svh] overflow-auto rounded-xl">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Brand</TableHead>
              <TableHead className="text-right">Target Sekarang</TableHead>
              <TableHead className="text-right">Target di File</TableHead>
              {hasActuals ? (
                <TableHead className="text-right">Realisasi</TableHead>
              ) : null}
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {changes.map(({ row, status, current, total }) => (
              <TableRow key={`${row.product_name}-${row.currency}`}>
                <TableCell className="font-medium">
                  {row.product_name}
                  {current && current.product_name !== row.product_name ? (
                    <span className="block font-normal text-muted-foreground text-xs">
                      masuk ke {current.product_name}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums">
                  {current
                    ? formatDealValue(current.total, current.currency)
                    : "–"}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatDealValue(total, row.currency)}
                </TableCell>
                {hasActuals ? (
                  <TableCell className="text-right tabular-nums">
                    {formatDealValue(sum(row.actuals ?? []), row.currency)}
                  </TableCell>
                ) : null}
                <TableCell>
                  <Badge variant="outline" className={STATUS[status].className}>
                    {STATUS[status].label}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <DialogFooter>
        <Button
          aria-busy={save.isPending}
          disabled={save.isPending || pending.length === 0}
          onClick={() => save.mutate(pending)}
        >
          {save.isPending
            ? "Menyimpan…"
            : pending.length === 0
              ? "Tidak ada perubahan"
              : `Simpan ${pending.length} target`}
        </Button>
      </DialogFooter>
    </>
  );
}
