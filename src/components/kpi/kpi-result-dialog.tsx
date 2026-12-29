// Form capaian satu bulan: angka, link bukti, dan catatan. PIC, atasannya, dan
// lead tim yang bisa mengisi; API tetap memeriksa izinnya.
import { MONTH_LABELS } from "@shared/hoshin";
import { formatKpi, type KpiRow, parseKpiNumber, picName } from "@shared/kpi";
import {
  KPI_EVIDENCE_MAX,
  KPI_NOTE_MAX,
  type KpiResultInput,
  kpiResultSchema,
} from "@shared/schemas/kpi";
import { useMutation } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { SaveLabel } from "@/components/save-label";
import { Button } from "@/components/ui/button";
import {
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
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { ApiError, toastApiError, unwrap } from "@/lib/api-error";
import { useRefreshKpis } from "@/lib/kpi";

type Draft = { value: string; evidence: string; note: string };
type Errors = Partial<Record<keyof Draft, string>>;

function toDraft(row: KpiRow, month: number): Draft {
  const result = row.results[month - 1];
  return {
    value: result ? formatKpi(result.value) : "",
    evidence: result?.evidence.join("\n") ?? "",
    note: result?.note ?? "",
  };
}

function read(draft: Draft): { input?: KpiResultInput; errors: Errors } {
  const value = parseKpiNumber(draft.value);
  if (value === null) {
    return { errors: { value: "Isi dengan angka 0 atau lebih." } };
  }
  const parsed = kpiResultSchema.safeParse({
    value,
    note: draft.note,
    evidence: draft.evidence
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  });
  if (parsed.success) return { input: parsed.data, errors: {} };
  const errors: Errors = {};
  for (const { path, message } of parsed.error.issues) {
    const field = path[0] as keyof Draft;
    const line = typeof path[1] === "number" ? `Link ${path[1] + 1}: ` : "";
    errors[field] ??= `${line}${message}`;
  }
  return { errors };
}

export function KpiResultDialog({
  row,
  month: initialMonth,
  onClose,
}: {
  row: KpiRow;
  month: number;
  onClose: () => void;
}) {
  const id = useId();
  const refresh = useRefreshKpis();
  const [month, setMonth] = useState(initialMonth);
  const [draft, setDraft] = useState(() => toDraft(row, initialMonth));
  const [errors, setErrors] = useState<Errors>({});
  const [deleting, setDeleting] = useState(false);
  const { item } = row;
  const stored = row.results[month - 1] ?? null;
  const label = MONTH_LABELS[month - 1] ?? "";
  const target = item.months[month - 1] ?? 0;
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(row, month));

  const save = useMutation({
    mutationFn: (input: KpiResultInput) =>
      unwrap(
        api.api.kpis[":id"].results[":month"].$put({
          param: { id: item.id, month: String(month) },
          json: input,
        }),
      ),
    onSuccess: async (_, input) => {
      toast.success(
        input.value === null
          ? `Capaian ${label} ${item.year} berhasil dihapus.`
          : `Capaian ${label} ${item.year} berhasil disimpan.`,
      );
      onClose();
      await refresh();
    },
    onError: (error) => {
      const fields = error instanceof ApiError ? error.fields : undefined;
      if (fields?.value || fields?.evidence || fields?.note) setErrors(fields);
      else toastApiError(error);
    },
  });

  const patch = (next: Partial<Draft>) => {
    setErrors({});
    setDraft((previous) => ({ ...previous, ...next }));
  };

  return (
    <>
      <FormDialog
        open
        onOpenChange={(open) => !open && onClose()}
        dirty={dirty}
        pending={save.isPending}
        className="max-h-[92svh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {stored ? "Ubah" : "Isi"} capaian KPI {item.code}
          </DialogTitle>
          <DialogDescription className="line-clamp-3">
            {item.title}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (save.isPending || !dirty) return;
            const { input, errors: found } = read(draft);
            setErrors(found);
            if (input) save.mutate(input);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id={`${id}-month`}
              label="Bulan"
              hint={
                dirty
                  ? "Simpan perubahan sebelum memilih bulan lain."
                  : undefined
              }
            >
              <Select
                value={String(month)}
                disabled={dirty || save.isPending}
                onValueChange={(value) => {
                  setMonth(Number(value));
                  setDraft(toDraft(row, Number(value)));
                }}
              >
                <SelectTrigger id={`${id}-month`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTH_LABELS.map((option, index) => (
                    <SelectItem key={option} value={String(index + 1)}>
                      {option} {item.year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              id={`${id}-value`}
              label="Capaian"
              error={errors.value}
              hint={
                target > 0
                  ? `Target ${label}: ${formatKpi(target)} ${item.unit}`
                  : `Tidak ada target di ${label}.`
              }
            >
              <Input
                id={`${id}-value`}
                inputMode="decimal"
                autoFocus
                className="text-right tabular-nums"
                aria-invalid={errors.value ? true : undefined}
                value={draft.value}
                onChange={(event) => patch({ value: event.target.value })}
              />
            </FormField>
          </div>
          {item.measurement ? (
            <div className="flex flex-col gap-1 rounded-xl bg-raised p-3 text-sm">
              <span className="font-medium">Cara Ukur</span>
              <p className="max-h-32 overflow-y-auto whitespace-pre-line text-muted-foreground">
                {item.measurement}
              </p>
            </div>
          ) : null}
          <FormField
            id={`${id}-evidence`}
            label="Tautan Bukti"
            error={errors.evidence}
            hint={`Masukkan satu tautan per baris, maksimal ${KPI_EVIDENCE_MAX} tautan. Gunakan tautan unggahan, folder foto, atau daftar hadir.`}
          >
            <Textarea
              id={`${id}-evidence`}
              rows={3}
              placeholder="https://"
              aria-invalid={errors.evidence ? true : undefined}
              value={draft.evidence}
              onChange={(event) => patch({ evidence: event.target.value })}
            />
          </FormField>
          <FormField id={`${id}-note`} label="Catatan" error={errors.note}>
            <Textarea
              id={`${id}-note`}
              rows={2}
              maxLength={KPI_NOTE_MAX}
              value={draft.note}
              onChange={(event) => patch({ note: event.target.value })}
            />
          </FormField>
          <p className="text-muted-foreground text-xs">
            PIC: {picName(item)}
            {stored?.updated_by
              ? `. Terakhir diperbarui oleh ${stored.updated_by}.`
              : ""}
          </p>
          <DialogFooter>
            {stored ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive sm:mr-auto"
                disabled={save.isPending}
                onClick={() => setDeleting(true)}
              >
                <Trash2 />
                Hapus capaian {label}
              </Button>
            ) : null}
            <Button
              aria-busy={save.isPending}
              type="submit"
              disabled={save.isPending || !dirty}
            >
              <SaveLabel
                pending={save.isPending}
                saved={false}
                label="Simpan capaian"
              />
            </Button>
          </DialogFooter>
        </form>
      </FormDialog>
      <ConfirmDialog
        open={deleting}
        onOpenChange={(next) => {
          if (!save.isPending) setDeleting(next);
        }}
        title={`Hapus capaian ${label} ${item.year}?`}
        description="Angka, link bukti, dan catatan bulan ini ikut terhapus."
        confirmLabel="Hapus"
        destructive
        pending={save.isPending}
        onConfirm={() => save.mutate({ value: null })}
      />
    </>
  );
}
