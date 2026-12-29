// Import Hoshin Plan Marketing: pilih file, periksa perubahan, cocokkan PIC ke
// akun, lalu simpan sekaligus.
import { sum } from "@shared/hoshin";
import { formatKpi } from "@shared/kpi";
import {
  type KpiFile,
  type KpiImportChange,
  matchPerson,
  planKpiImport,
} from "@shared/kpi-import";
import type { KpisResponse } from "@shared/types";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { toast } from "sonner";
import { FormField } from "@/components/form-field";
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
import { kpisQueryOptions, useRefreshKpis } from "@/lib/kpi";
import { readKpiFile } from "@/lib/target-file";
import { PicMapping } from "./pic-select";

const STATUS: Record<
  KpiImportChange["status"],
  { label: string; className: string }
> = {
  new: { label: "Baru", className: "border-positive/40 bg-positive/10" },
  changed: { label: "Berubah", className: "border-chart-1/40 bg-chart-1/10" },
  same: { label: "Sama", className: "text-muted-foreground" },
};

export function KpiImportDialog({
  year,
  years,
  onClose,
  onImported,
}: {
  year: number;
  years: readonly number[];
  onClose: () => void;
  onImported: (year: number) => void;
}) {
  const inputId = useId();
  const [reading, setReading] = useState(false);
  const [file, setFile] = useState<KpiFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [planYear, setPlanYear] = useState(year);

  async function pick(selected: File | undefined) {
    setFile(null);
    setFileError(null);
    if (!selected) return;
    setReading(true);
    try {
      const parsed = await readKpiFile(selected);
      if (parsed.rows.length === 0) {
        setFileError(parsed.errors[0] ?? "Tidak ada KPI yang terbaca.");
        return;
      }
      setPlanYear(parsed.year ?? year);
      setFile(parsed);
    } catch (error) {
      setFileError(errorMessage(error));
    } finally {
      setReading(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Impor Hoshin Plan Marketing</DialogTitle>
          <DialogDescription>
            Gunakan file dengan kolom Nomor Strategy, Nama Strategy, PIC, dan
            target bulanan. Capaian yang sudah tercatat di RADAR tetap
            tersimpan.
          </DialogDescription>
        </DialogHeader>
        <FormField id={inputId} label="File XLSX">
          <Input
            id={inputId}
            type="file"
            disabled={reading}
            aria-busy={reading}
            aria-invalid={!!fileError}
            aria-describedby={fileError ? `${inputId}-error` : undefined}
            accept=".xlsx"
            onChange={(event) => void pick(event.target.files?.[0])}
          />
        </FormField>
        {reading && (
          <p role="status" className="text-muted-foreground text-sm">
            Membaca file KPI…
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
            year={planYear}
            years={[...new Set([...years, planYear])].sort()}
            onYearChange={setPlanYear}
            onImported={() => {
              onImported(planYear);
              onClose();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

type ReviewProps = {
  file: KpiFile;
  year: number;
  years: readonly number[];
  onYearChange: (year: number) => void;
  onImported: () => void;
};

function ImportReview(props: ReviewProps) {
  const stored = useQuery(kpisQueryOptions(props.year));
  if (stored.isPending)
    return (
      <LoadingBlock label="Memuat KPI pembanding…">
        <Skeleton className="h-64 rounded-xl" />
      </LoadingBlock>
    );
  if (stored.isError) {
    return (
      <QueryError error={stored.error} onRetry={() => void stored.refetch()} />
    );
  }
  return <Review key={props.year} {...props} stored={stored.data} />;
}

function Review({
  file,
  year,
  years,
  onYearChange,
  onImported,
  stored,
}: ReviewProps & { stored: KpisResponse }) {
  const id = useId();
  const refresh = useRefreshKpis();
  const [teamId, setTeamId] = useState(stored.teams[0]?.id ?? "");
  const [chosen, setChosen] = useState<ReadonlyMap<string, string | null>>(
    new Map(),
  );
  const team = stored.teams.find((option) => option.id === teamId);
  const people = team?.people ?? [];
  const items = stored.items.filter((item) => item.tenant_id === teamId);
  const { changes, missing } = planKpiImport(file, items);
  const pending = changes.filter((change) => change.status !== "same");

  const counts = new Map<string, number>();
  for (const { pic_name } of file.rows) {
    counts.set(pic_name, (counts.get(pic_name) ?? 0) + 1);
  }
  const known = (name: string) =>
    items.find((item) => item.pic.name === name && item.pic.id)?.pic.id ?? null;
  const links = new Map(
    [...counts.keys()].map((name) => {
      const picked = chosen.get(name);
      return [
        name,
        picked === undefined
          ? (known(name) ?? matchPerson(name, people))
          : picked,
      ];
    }),
  );
  const relinked = [...links].filter(
    ([name, person]) => known(name) !== person,
  );
  const unlinked = [...links.values()].filter((person) => person === null);

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.kpis.import.$post({
          json: {
            tenant_id: teamId,
            year,
            people: [...links].map(([name, personnel_id]) => ({
              name,
              personnel_id,
            })),
            rows: file.rows,
          },
        }),
      ),
    onSuccess: async (result) => {
      toast.success(
        `${result.saved} KPI untuk tahun ${result.year} berhasil disimpan.`,
      );
      onImported();
      await refresh();
    },
    onError: toastApiError,
  });

  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        {stored.teams.length > 1 ? (
          <FormField id={`${id}-team`} label="Tim">
            <Select
              value={teamId}
              onValueChange={(next) => {
                setTeamId(next);
                setChosen(new Map());
              }}
            >
              <SelectTrigger id={`${id}-team`} className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stored.teams.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : null}
        <FormField id={`${id}-year`} label="Tahun Rencana">
          <Select
            value={String(year)}
            onValueChange={(value) => onYearChange(Number(value))}
          >
            <SelectTrigger id={`${id}-year`} className="w-32">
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
        </FormField>
        <p className="pb-2 text-muted-foreground text-sm">
          {file.rows.length} KPI, {counts.size} PIC
        </p>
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
      {missing.length > 0 ? (
        <Alert>
          <AlertDescription>
            {missing.length} KPI yang tidak ada di file tetap tersimpan di RADAR
            (
            {missing
              .slice(0, 5)
              .map((item) => item.code)
              .join(", ")}
            {missing.length > 5 ? ", dan lainnya" : ""}).
          </AlertDescription>
        </Alert>
      ) : null}
      <section className="flex flex-col gap-3">
        <h3 className="font-medium text-sm">Akun PIC</h3>
        <PicMapping
          names={[...counts].map(([name, count]) => ({ name, count }))}
          links={links}
          people={people}
          onChange={(name, person) =>
            setChosen(new Map(chosen).set(name, person))
          }
        />
        {unlinked.length > 0 ? (
          <p className="text-muted-foreground text-xs">
            {unlinked.length} PIC belum terhubung ke akun
            {team?.name ? ` di tim ${team.name}` : ""}. Anda dapat menyimpan
            rencana sekarang dan menghubungkan akun nanti melalui tombol
            Hubungkan PIC.
          </p>
        ) : null}
      </section>
      <div className="table-surface max-h-[40svh] overflow-auto rounded-xl">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>KPI</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead className="text-right">Target {year}</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {changes.map(({ row, status }) => (
              <TableRow key={row.code}>
                <TableCell className="min-w-56 whitespace-normal">
                  <span className="line-clamp-2">{row.title}</span>
                  <span className="text-muted-foreground text-xs">
                    {row.code}
                  </span>
                </TableCell>
                <TableCell>{row.pic_name}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatKpi(sum(row.months))}
                  <span className="block max-w-32 truncate text-muted-foreground text-xs">
                    {row.unit}
                  </span>
                </TableCell>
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
          disabled={
            save.isPending ||
            !team ||
            (pending.length === 0 && relinked.length === 0)
          }
          onClick={() => save.mutate()}
        >
          {save.isPending
            ? "Menyimpan…"
            : pending.length > 0
              ? `Simpan ${pending.length} KPI`
              : relinked.length > 0
                ? "Simpan PIC"
                : "Tidak ada perubahan"}
        </Button>
      </DialogFooter>
    </>
  );
}
