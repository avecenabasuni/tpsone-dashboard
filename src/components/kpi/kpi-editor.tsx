// Form admin untuk satu KPI: nama, cara ukur, satuan, PIC, dan target per bulan.
import { MONTH_LABELS, sum } from "@shared/hoshin";
import { formatKpi, parseKpiNumber } from "@shared/kpi";
import { type KpiUpdateInput, kpiUpdateSchema } from "@shared/schemas/kpi";
import type { KpiPersonRef, KpiView } from "@shared/types";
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
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { ApiError, toastApiError, unwrap } from "@/lib/api-error";
import { useRefreshKpis } from "@/lib/kpi";
import { PicSelect } from "./pic-select";

type Draft = Omit<KpiUpdateInput, "months"> & { months: string[] };
type Errors = Partial<Record<keyof Draft, string>>;

function toDraft(item: KpiView): Draft {
  return {
    title: item.title,
    category: item.category,
    measurement: item.measurement,
    unit: item.unit,
    pic_id: item.pic.id,
    months: item.months.map(formatKpi),
  };
}

function read(draft: Draft): { input?: KpiUpdateInput; errors: Errors } {
  const months = draft.months.map((value) =>
    value.trim() === "" ? 0 : parseKpiNumber(value),
  );
  const wrong = months.indexOf(null);
  if (wrong !== -1) {
    return {
      errors: {
        months: `Target ${MONTH_LABELS[wrong]} harus angka 0 atau lebih.`,
      },
    };
  }
  const parsed = kpiUpdateSchema.safeParse({ ...draft, months });
  if (parsed.success) return { input: parsed.data, errors: {} };
  const errors: Errors = {};
  for (const { path, message } of parsed.error.issues) {
    errors[path[0] as keyof Draft] ??= message;
  }
  return { errors };
}

export function KpiEditor({
  item,
  people,
  onClose,
}: {
  item: KpiView;
  people: readonly KpiPersonRef[];
  onClose: () => void;
}) {
  const id = useId();
  const refresh = useRefreshKpis();
  const [draft, setDraft] = useState(() => toDraft(item));
  const [errors, setErrors] = useState<Errors>({});
  const [deleting, setDeleting] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(item));
  const total = sum(draft.months.map((value) => parseKpiNumber(value) ?? 0));

  const save = useMutation({
    mutationFn: (input: KpiUpdateInput) =>
      unwrap(api.api.kpis[":id"].$put({ param: { id: item.id }, json: input })),
    onSuccess: async () => {
      toast.success(`KPI ${item.code} berhasil disimpan.`);
      onClose();
      await refresh();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fields) setErrors(error.fields);
      else toastApiError(error);
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      unwrap(api.api.kpis[":id"].$delete({ param: { id: item.id } })),
    onSuccess: async () => {
      toast.success(`KPI ${item.code} berhasil dihapus.`);
      onClose();
      await refresh();
    },
    onError: toastApiError,
  });
  const pending = save.isPending || remove.isPending;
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
        pending={pending}
        className="max-h-[92svh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>Ubah KPI {item.code}</DialogTitle>
          <DialogDescription>
            Impor berikutnya akan mengganti data KPI ini sesuai isi file.
            Capaian yang sudah tercatat tetap tersimpan.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (pending || !dirty) return;
            const { input, errors: found } = read(draft);
            setErrors(found);
            if (input) save.mutate(input);
          }}
        >
          <FormField id={`${id}-title`} label="Nama KPI" error={errors.title}>
            <Textarea
              id={`${id}-title`}
              rows={3}
              value={draft.title}
              aria-invalid={errors.title ? true : undefined}
              onChange={(event) => patch({ title: event.target.value })}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id={`${id}-pic`} label="PIC" error={errors.pic_id}>
              <PicSelect
                id={`${id}-pic`}
                value={draft.pic_id}
                people={people}
                onChange={(pic_id) => patch({ pic_id })}
              />
            </FormField>
            <FormField
              id={`${id}-category`}
              label="Kategori"
              error={errors.category}
            >
              <Input
                id={`${id}-category`}
                value={draft.category}
                aria-invalid={errors.category ? true : undefined}
                onChange={(event) => patch({ category: event.target.value })}
              />
            </FormField>
            <FormField id={`${id}-unit`} label="Satuan" error={errors.unit}>
              <Input
                id={`${id}-unit`}
                value={draft.unit}
                aria-invalid={errors.unit ? true : undefined}
                onChange={(event) => patch({ unit: event.target.value })}
              />
            </FormField>
          </div>
          <FormField
            id={`${id}-measurement`}
            label="Cara Ukur"
            error={errors.measurement}
          >
            <Textarea
              id={`${id}-measurement`}
              rows={4}
              value={draft.measurement}
              aria-invalid={errors.measurement ? true : undefined}
              onChange={(event) => patch({ measurement: event.target.value })}
            />
          </FormField>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-medium text-sm">
              Target per Bulan
              <span className="font-normal text-muted-foreground">
                {" "}
                ({formatKpi(total)} {draft.unit} setahun)
              </span>
            </legend>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {MONTH_LABELS.map((month, index) => (
                <div key={month} className="flex min-w-0 flex-col gap-1">
                  <label
                    htmlFor={`${id}-month-${index}`}
                    className="text-muted-foreground text-xs"
                  >
                    {month}
                  </label>
                  <Input
                    id={`${id}-month-${index}`}
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    value={draft.months[index] ?? ""}
                    onChange={(event) =>
                      patch({
                        months: draft.months.map((value, at) =>
                          at === index ? event.target.value : value,
                        ),
                      })
                    }
                  />
                </div>
              ))}
            </div>
            {errors.months ? (
              <p className="text-destructive text-xs" role="alert">
                {errors.months}
              </p>
            ) : null}
          </fieldset>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive sm:mr-auto"
              disabled={pending}
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
              Hapus KPI
            </Button>
            <Button
              aria-busy={save.isPending}
              type="submit"
              disabled={pending || !dirty}
            >
              <SaveLabel
                pending={save.isPending}
                saved={false}
                label="Simpan perubahan"
              />
            </Button>
          </DialogFooter>
        </form>
      </FormDialog>
      <ConfirmDialog
        open={deleting}
        onOpenChange={(next) => {
          if (!remove.isPending) setDeleting(next);
        }}
        title={`Hapus KPI ${item.code}?`}
        description="Target, capaian, dan buktinya ikut terhapus. KPI turunannya tetap ada sebagai KPI utama."
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
