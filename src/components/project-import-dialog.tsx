import { IMPORT_CHUNK_SIZE, type ImportRawRow } from "@shared/project-import";
import type { ImportAction } from "@shared/schemas/project-import";
import { TENANT_DIVISION_LABELS, TENANT_DIVISIONS } from "@shared/tenant";
import type {
  ImportCommitResult,
  ImportPreviewResponse,
  ImportRowResult,
  MeResponse,
} from "@shared/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { TenantField } from "@/components/tenant-field";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { errorMessage, unwrap } from "@/lib/api-error";
import {
  downloadCsvTemplate,
  downloadXlsxTemplate,
  readImportFile,
} from "@/lib/project-import";
import { queryKeys } from "@/lib/query-keys";
import { useTenantField } from "@/lib/tenant-create";
import { cn } from "@/lib/utils";

type Step = "pick" | "review" | "saving" | "done";

const STATUS_LABEL: Record<ImportRowResult["status"], string> = {
  new: "Baru",
  match: "Cocok",
  error: "Error",
};

const STATUS_CLASS: Record<ImportRowResult["status"], string> = {
  new: "border-positive/40 bg-positive/10 text-foreground",
  match: "border-chart-1/40 bg-chart-1/10 text-foreground",
  error: "border-destructive/40 bg-destructive/10 text-destructive",
};

/** Aksi bawaan: baris cocok dilewati supaya data yang ada tidak tertimpa. */
function defaultAction(row: ImportRowResult): ImportAction {
  if (row.status === "new") return "create";
  return "skip";
}

/**
 * Import project Funnel dari XLSX/CSV: unduh template per divisi, unggah,
 * pratinjau per baris (baru/cocok/error), pilih aksi, lalu simpan bertahap.
 */
export function ProjectImportDialog({
  open,
  onOpenChange,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  me: MeResponse;
}) {
  const queryClient = useQueryClient();
  const tenantField = useTenantField(me, "deals");
  const tenantId = tenantField.tenantId ?? undefined;
  const fileInputId = useId();
  const [step, setStep] = useState<Step>("pick");
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRawRow[]>([]);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [actions, setActions] = useState<Record<number, ImportAction>>({});
  const [fileError, setFileError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<ImportCommitResult[]>([]);

  const reset = () => {
    setStep("pick");
    setFileName(null);
    setRows([]);
    setPreview(null);
    setActions({});
    setFileError(null);
    setWarning(null);
    setProgress({ done: 0, total: 0 });
    setResults([]);
  };

  const previewMutation = useMutation({
    mutationFn: (fileRows: ImportRawRow[]) =>
      unwrap(
        api.api.projects.import.preview.$post({
          json: { tenant_id: tenantId, rows: fileRows },
        }),
      ),
    onSuccess: (data) => {
      setPreview(data);
      setActions(
        Object.fromEntries(data.rows.map((r) => [r.index, defaultAction(r)])),
      );
      setStep("review");
    },
    onError: (error) => setFileError(errorMessage(error)),
  });

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    setWarning(null);
    setFileName(file.name);
    try {
      const parsed = await readImportFile(file);
      if (parsed.missingHeaders.length > 0) {
        setFileError(
          `Kolom wajib tidak ada: ${parsed.missingHeaders.join(", ")}. Pakai template di atas.`,
        );
        return;
      }
      if (parsed.rows.length === 0) {
        setFileError("File tidak berisi baris data.");
        return;
      }
      const notes = [
        parsed.unknownHeaders.length > 0
          ? `Kolom diabaikan: ${parsed.unknownHeaders.join(", ")}.`
          : null,
        parsed.truncated ? "Hanya 500 baris pertama yang dibaca." : null,
      ].filter(Boolean);
      setWarning(notes.length > 0 ? notes.join(" ") : null);
      setRows(parsed.rows);
      previewMutation.mutate(parsed.rows);
    } catch (error) {
      setFileError(
        error instanceof Error ? error.message : "File tidak bisa dibaca.",
      );
    }
  };

  const toSave = (preview?.rows ?? []).filter(
    (row) => row.status !== "error" && actions[row.index] !== "skip",
  );

  const save = async () => {
    const items = toSave.map((row) => ({
      index: row.index,
      row: rows[row.index] ?? {},
      action: actions[row.index] ?? "skip",
    }));
    setStep("saving");
    setProgress({ done: 0, total: items.length });
    const collected: ImportCommitResult[] = [];
    for (let start = 0; start < items.length; start += IMPORT_CHUNK_SIZE) {
      const chunk = items.slice(start, start + IMPORT_CHUNK_SIZE);
      try {
        const response = await unwrap(
          api.api.projects.import.commit.$post({
            json: { tenant_id: tenantId, rows: chunk },
          }),
        );
        collected.push(...response.results);
      } catch (error) {
        const message = errorMessage(error);
        collected.push(
          ...chunk.map((item) => ({
            index: item.index,
            status: "error" as const,
            project_id: null,
            message,
          })),
        );
      }
      setProgress({ done: collected.length, total: items.length });
    }
    setResults(collected);
    setStep("done");
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all }),
    ]);
    const saved = collected.filter(
      (r) => r.status === "created" || r.status === "updated",
    ).length;
    toast.success(`${saved} baris tersimpan.`);
  };

  const setAllMatches = (action: ImportAction) => {
    setActions((current) => {
      const next = { ...current };
      for (const row of preview?.rows ?? []) {
        if (row.status === "match") next[row.index] = action;
      }
      return next;
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (step === "saving") return;
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Impor project dari XLSX atau CSV</DialogTitle>
          <DialogDescription>
            Periksa setiap baris sebelum menyimpan. Aturan pengisian sama dengan
            formulir Tambah project.
          </DialogDescription>
        </DialogHeader>

        {step === "pick" ? (
          <div className="flex flex-col gap-5">
            {tenantField.visible ? (
              <TenantField
                id="import-tenant"
                value={tenantField.tenantId}
                options={tenantField.options}
                onChange={tenantField.setTenantId}
              />
            ) : null}

            <section className="flex flex-col gap-3">
              <h3 className="font-medium text-sm">Template per Divisi</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {TENANT_DIVISIONS.map((division) => (
                  <div
                    key={division}
                    className="flex flex-col gap-2 rounded-xl bg-raised p-4"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <FileSpreadsheet
                        className="size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      {TENANT_DIVISION_LABELS[division]}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      Judul kolom, satu baris contoh, dan sheet Petunjuk.
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-border"
                        onClick={() =>
                          void downloadXlsxTemplate(division).catch(() =>
                            toast.error("Template gagal dibuat."),
                          )
                        }
                      >
                        XLSX
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-border"
                        onClick={() =>
                          void downloadCsvTemplate(division).catch(() =>
                            toast.error("Template gagal dibuat."),
                          )
                        }
                      >
                        CSV
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-2">
              <h3 className="font-medium text-sm">File</h3>
              <label
                htmlFor={fileInputId}
                className={cn(
                  "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center text-sm transition-colors duration-150 ease-enterprise hover:bg-raised",
                  previewMutation.isPending && "pointer-events-none opacity-60",
                )}
              >
                <Upload
                  className="size-5 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="font-medium">
                  {previewMutation.isPending
                    ? `Memeriksa ${fileName ?? "file"}...`
                    : "Pilih file .xlsx atau .csv"}
                </span>
                <span className="text-muted-foreground text-xs">
                  Maksimal 500 baris dan 5 MB.
                </span>
              </label>
              <input
                id={fileInputId}
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                disabled={previewMutation.isPending}
                onChange={(event) => {
                  void handleFile(event.currentTarget.files?.[0]);
                  event.currentTarget.value = "";
                }}
              />
              {fileError ? (
                <Alert variant="destructive">
                  <AlertDescription>{fileError}</AlertDescription>
                </Alert>
              ) : null}
            </section>
          </div>
        ) : null}

        {step === "review" && preview ? (
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{fileName}:</span>
              <Badge variant="outline" className={STATUS_CLASS.new}>
                {preview.counts.new} baru
              </Badge>
              <Badge variant="outline" className={STATUS_CLASS.match}>
                {preview.counts.match} cocok
              </Badge>
              <Badge variant="outline" className={STATUS_CLASS.error}>
                {preview.counts.error} error
              </Badge>
              {preview.counts.match > 0 ? (
                <span className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="border-border"
                    onClick={() => setAllMatches("update")}
                  >
                    Update semua yang cocok
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setAllMatches("skip")}
                  >
                    Lewati semua yang cocok
                  </Button>
                </span>
              ) : null}
            </div>
            {warning ? (
              <p className="text-muted-foreground text-xs">{warning}</p>
            ) : null}
            {preview.counts.match > 0 ? (
              <p className="text-muted-foreground text-xs">
                Update mengganti nilai deal, BANT, POC, status, dan catatan
                dengan isi file, serta menambah stage dan produk (tidak
                menghapus yang sudah ada).
              </p>
            ) : null}
            <div className="table-surface hidden max-h-[50svh] overflow-auto rounded-xl sm:block">
              <Table aria-label="Pratinjau Import">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">Baris</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead className="w-40">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((row) => (
                    <PreviewRow
                      key={row.index}
                      row={row}
                      action={actions[row.index] ?? "skip"}
                      onAction={(action) =>
                        setActions((current) => ({
                          ...current,
                          [row.index]: action,
                        }))
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
            {/* Layar kecil: satu kartu per baris, aksi selalu terlihat. */}
            <ul className="flex max-h-[55svh] flex-col gap-2 overflow-y-auto sm:hidden">
              {preview.rows.map((row) => (
                <li
                  key={row.index}
                  className="flex flex-col gap-2 rounded-xl border p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground text-xs tabular-nums">
                      Baris {row.index + 2}
                    </span>
                    <Badge
                      variant="outline"
                      className={STATUS_CLASS[row.status]}
                    >
                      {STATUS_LABEL[row.status]}
                    </Badge>
                  </div>
                  <RowDetails row={row} />
                  <RowAction
                    row={row}
                    action={actions[row.index] ?? "skip"}
                    onAction={(action) =>
                      setActions((current) => ({
                        ...current,
                        [row.index]: action,
                      }))
                    }
                  />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {step === "saving" ? (
          <div className="flex flex-col gap-3 py-6" role="status">
            <span className="text-sm">
              Menyimpan {progress.done} dari {progress.total} baris…
            </span>
            <div className="h-2 overflow-hidden rounded-none bg-muted">
              <div
                className="h-full rounded-none bg-brand transition-[width] duration-300 ease-enterprise"
                style={{
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
        ) : null}

        {step === "done" ? <ImportSummary results={results} /> : null}

        <DialogFooter>
          {step === "review" ? (
            <>
              <Button type="button" variant="outline" onClick={reset}>
                Ganti file
              </Button>
              <Button
                type="button"
                disabled={toSave.length === 0}
                onClick={() => void save()}
              >
                Impor {toSave.length} baris
              </Button>
            </>
          ) : step === "done" ? (
            <Button
              type="button"
              onClick={() => {
                onOpenChange(false);
                reset();
              }}
            >
              Selesai
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Ringkasan project, alasan error, dan catatan satu baris pratinjau. */
function RowDetails({ row }: { row: ImportRowResult }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {row.summary ? (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">{row.summary.customer}</span>
          <span className="flex flex-wrap gap-x-3 text-muted-foreground text-xs">
            <span>PIC {row.summary.owner}</span>
            <span>{row.summary.products.join(", ")}</span>
          </span>
          <span className="flex flex-wrap gap-x-3 text-muted-foreground text-xs">
            <span>{row.summary.deal}</span>
            {row.summary.stages.length > 0 && (
              <span>{row.summary.stages.join(", ")}</span>
            )}
            {row.summary.funnel_status && (
              <span>{row.summary.funnel_status}</span>
            )}
          </span>
          {row.match ? (
            <span className="text-xs">
              Cocok dengan project {row.match.customer_name} milik{" "}
              {row.match.owner_short_name}.
            </span>
          ) : null}
        </div>
      ) : null}
      {row.errors.length > 0 ? (
        <ul className="flex list-disc flex-col gap-0.5 pl-4 text-destructive text-xs">
          {row.errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
      {row.notes.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-muted-foreground text-xs">
          {row.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function RowAction({
  row,
  action,
  onAction,
}: {
  row: ImportRowResult;
  action: ImportAction;
  onAction: (action: ImportAction) => void;
}) {
  if (row.status === "error") {
    return <span className="text-muted-foreground text-xs">Tidak diimpor</span>;
  }
  return (
    <Select
      value={action}
      onValueChange={(next) => onAction(next as ImportAction)}
    >
      <SelectTrigger
        className="h-8 w-full"
        aria-label={`Aksi baris ${row.index + 2}`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {row.status === "match" ? (
          <SelectItem value="update">Update</SelectItem>
        ) : (
          <SelectItem value="create">Buat baru</SelectItem>
        )}
        <SelectItem value="skip">Lewati</SelectItem>
      </SelectContent>
    </Select>
  );
}

function PreviewRow({
  row,
  action,
  onAction,
}: {
  row: ImportRowResult;
  action: ImportAction;
  onAction: (action: ImportAction) => void;
}) {
  return (
    <TableRow className="align-top">
      <TableCell className="tabular-nums">{row.index + 2}</TableCell>
      <TableCell>
        <Badge variant="outline" className={STATUS_CLASS[row.status]}>
          {STATUS_LABEL[row.status]}
        </Badge>
      </TableCell>
      <TableCell className="min-w-64 whitespace-normal">
        <RowDetails row={row} />
      </TableCell>
      <TableCell>
        <RowAction row={row} action={action} onAction={onAction} />
      </TableCell>
    </TableRow>
  );
}

function ImportSummary({ results }: { results: ImportCommitResult[] }) {
  const count = (status: ImportCommitResult["status"]) =>
    results.filter((r) => r.status === status).length;
  const failed = results.filter((r) => r.status === "error");
  return (
    <div className="flex flex-col gap-3" role="status">
      <p className="text-sm">
        {count("created")} dibuat, {count("updated")} diperbarui,{" "}
        {count("skipped")} dilewati, {failed.length} gagal.
      </p>
      {failed.length > 0 ? (
        <ul className="flex max-h-60 flex-col gap-1 overflow-auto rounded-xl bg-raised p-3 text-sm">
          {failed.map((result) => (
            <li key={result.index}>
              Baris {result.index + 2}: {result.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
