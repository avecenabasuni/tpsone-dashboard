import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { errorMessage, unwrap } from "@/lib/api-error";
import {
  downloadRenewalTemplate,
  type ImportRow,
  importRenewals,
  readRenewalFile,
} from "@/lib/renewal-import";

/** Opens its own trigger. Called after the entire batch has been saved. */
export function RenewalImportDialog({
  onImported,
  readOnly,
}: {
  onImported: () => void;
  readOnly: boolean;
}) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [results, setResults] = useState<
    { index: number; error: string | null }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  async function choose(file?: File) {
    setRows([]);
    setResults([]);
    setError("");
    setFileName(file?.name ?? "");
    if (!file) return;
    setBusy(true);
    try {
      const parsed = await readRenewalFile(file);
      if (readOnly) {
        setRows(parsed);
        setResults(parsed.map((_, index) => ({ index, error: null })));
        return;
      }
      const preview = await unwrap(
        importRenewals({ json: { rows: parsed, commit: false } }),
      );
      setRows(parsed);
      setResults(preview.rows);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (readOnly) return;
    setBusy(true);
    setError("");
    try {
      const result = await unwrap(
        importRenewals({ json: { rows, commit: true } }),
      );
      setResults(result.rows);
      if (result.saved) {
        toast.success(`${result.rows.length} layanan berhasil diimpor.`);
        setOpen(false);
        setRows([]);
        setResults([]);
        setFileName("");
        onImported();
      } else
        setError(
          "Data berubah atau ada baris yang tidak valid. Tidak ada data yang disimpan.",
        );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const invalid = results.filter((row) => row.error).length;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          if (next) {
            setRows([]);
            setResults([]);
            setFileName("");
            setError("");
          }
          setOpen(next);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">Impor Excel</Button>
      </DialogTrigger>
      <DialogContent
        className="sm:max-w-3xl"
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Impor kontrak</DialogTitle>
          <DialogDescription>
            Unduh template, isi satu layanan per baris, lalu periksa hasil
            sebelum menyimpan. Maksimal 100 baris dan 5 MB.
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
          {readOnly && (
            <p className="text-sm text-muted-foreground">
              Mode pratinjau hanya membaca file di perangkat Anda. Pemeriksaan
              data master dan penyimpanan memerlukan koneksi ke server RADAR.
            </p>
          )}
          <Button
            variant="outline"
            type="button"
            onClick={() =>
              void downloadRenewalTemplate().catch((e) =>
                setError(errorMessage(e)),
              )
            }
          >
            Unduh template Excel
          </Button>
          <div className="grid gap-2">
            <label htmlFor={inputId} className="text-sm font-medium">
              File Excel
            </label>
            <Input
              id={inputId}
              type="file"
              accept=".xlsx"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                void choose(file);
              }}
              className="text-sm"
            />
          </div>
          {busy && (
            <p role="status" className="text-sm">
              Memproses data…
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {results.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm">
                {fileName} ({results.length} baris).{" "}
                {readOnly
                  ? "Data belum divalidasi."
                  : invalid
                    ? `Perbaiki ${invalid} baris dalam file, lalu unggah kembali.`
                    : "Semua baris siap disimpan."}
              </p>
              <div className="max-h-72 overflow-auto rounded-xl bg-raised/40">
                <table className="w-full min-w-[52rem] text-left text-sm">
                  <thead>
                    <tr>
                      <th className="p-2">Baris Excel</th>
                      <th className="p-2">Customer</th>
                      <th className="p-2">Layanan</th>
                      <th className="p-2">Tanggal Berakhir</th>
                      <th className="p-2">PIC</th>
                      <th className="p-2">Nilai Layanan</th>
                      <th className="p-2">Hasil</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r) => (
                      <tr key={r.index} className="align-top">
                        <td className="p-2">{rows[r.index]?.line}</td>
                        <td className="p-2">{rows[r.index]?.customer}</td>
                        <td className="p-2">
                          {rows[r.index]?.product} ({rows[r.index]?.kind})
                        </td>
                        <td className="p-2 tabular-nums">
                          {rows[r.index]?.ends_on}
                        </td>
                        <td className="p-2">
                          <div>{rows[r.index]?.owner}</div>
                          {rows[r.index]?.technical && (
                            <div className="text-muted-foreground">
                              {rows[r.index]?.technical} (TPS)
                            </div>
                          )}
                        </td>
                        <td className="p-2 tabular-nums">
                          {rows[r.index]?.amount
                            ? `${rows[r.index]?.currency || "IDR"} ${rows[r.index]?.amount}`
                            : "Belum diisi"}
                        </td>
                        <td
                          className={r.error ? "p-2 text-destructive" : "p-2"}
                        >
                          {readOnly
                            ? "Belum diperiksa"
                            : (r.error ?? "Siap disimpan")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Batal
          </Button>
          <Button
            type="button"
            disabled={
              readOnly ||
              busy ||
              !results.length ||
              results.some((r) => r.error)
            }
            onClick={() => void save()}
          >
            {results.length
              ? `Simpan ${results.length} layanan`
              : "Simpan layanan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
