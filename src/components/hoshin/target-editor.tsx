// Form satu target brand: target dan realisasi per bulan, FY principal, dan
// nama lain brand. Hanya admin yang bisa membukanya; API tetap memeriksa izin.

import { defaultFiscalStart, findByBrand, knownAliases } from "@shared/brands";
import { formatDealValue, formatNumber } from "@shared/format";
import { MONTH_LABELS, splitEvenly, sum } from "@shared/hoshin";
import type { DealCurrency } from "@shared/schemas/project";
import { USD_IDR_MAX, USD_IDR_MIN } from "@shared/schemas/targets";
import type { TargetView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog } from "@/components/form-dialog";
import { MoneyInput } from "@/components/money-input";
import { SaveLabel } from "@/components/save-label";
import { Button } from "@/components/ui/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { productsQueryOptions } from "@/lib/master-data";
import { queryKeys } from "@/lib/query-keys";

const NO_TIER = "none";

type Draft = {
  product_name: string;
  currency: DealCurrency;
  months: number[];
  actuals: number[];
  tier: number | null;
  fy_start: string;
  principal_ytd: number;
  previous_actual: number;
  usd_idr_rate: number;
  aliases: string;
};

function toDraft(item: TargetView | null, year: number): Draft {
  return {
    product_name: item?.product_name ?? "",
    currency: item?.currency ?? "USD",
    months: item?.months ?? splitEvenly(0),
    actuals: item?.actuals ?? splitEvenly(0),
    tier: item?.tier ?? null,
    fy_start: item?.fy_start ?? `${year}-01`,
    principal_ytd: item?.principal_ytd ?? 0,
    previous_actual: item?.previous_actual ?? 0,
    usd_idr_rate: item?.usd_idr_rate ?? 0,
    aliases: item?.aliases.join(", ") ?? "",
  };
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}

export function TargetEditor({
  open,
  onOpenChange,
  item,
  items,
  year,
  yearRate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` = target baru. */
  item: TargetView | null;
  /** Target tahun ini, untuk mencegah brand yang sama dibuat dua kali. */
  items: readonly TargetView[];
  year: number;
  /** Kurs tahunan, dipakai bila brand tidak punya kurs khusus. */
  yearRate: number | null;
}) {
  const queryClient = useQueryClient();
  const [original] = useState(() => toDraft(item, year));
  const [draft, setDraft] = useState(original);
  const [deleting, setDeleting] = useState(false);
  const listId = useId();
  const { data: products = [] } = useQuery(productsQueryOptions(true));
  const names = [...new Set(products.map((product) => product.name))];
  const dirty = JSON.stringify(draft) !== JSON.stringify(original);
  const patch = (next: Partial<Draft>) => setDraft({ ...draft, ...next });
  const setMonth = (
    key: "months" | "actuals",
    index: number,
    value: number,
  ) => {
    patch({
      [key]: draft[key].map((old, i) => (i === index ? value : old)),
    });
  };
  const duplicate =
    item === null && draft.product_name.trim() !== ""
      ? findByBrand(
          items.filter((x) => x.currency === draft.currency),
          draft.product_name,
        )
      : undefined;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.targets(year) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
    ]);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.targets.$put({
          json: {
            ...draft,
            year,
            principal_ytd: draft.principal_ytd || null,
            previous_actual: draft.previous_actual || null,
            usd_idr_rate: draft.usd_idr_rate || null,
            fy_start: draft.fy_start || null,
            aliases: draft.aliases
              .split(",")
              .map((alias) => alias.trim())
              .filter((alias) => alias !== ""),
          },
        }),
      ),
    onSuccess: async (saved) => {
      toast.success(`Target ${saved.product_name} berhasil disimpan.`);
      await refresh();
      onOpenChange(false);
    },
    onError: toastApiError,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.api.targets[":id"].$delete({ param: { id } })),
    onSuccess: async () => {
      toast.success("Target berhasil dihapus.");
      await refresh();
      setDeleting(false);
      onOpenChange(false);
    },
    onError: (error) => {
      setDeleting(false);
      toastApiError(error);
    },
  });
  const pending = save.isPending || remove.isPending;
  const rateValid =
    draft.usd_idr_rate === 0 ||
    (draft.usd_idr_rate >= USD_IDR_MIN && draft.usd_idr_rate <= USD_IDR_MAX);
  const canSave =
    !pending &&
    dirty &&
    duplicate === undefined &&
    rateValid &&
    draft.product_name.trim() !== "";

  return (
    <>
      <FormDialog
        open={open && !deleting}
        onOpenChange={onOpenChange}
        dirty={dirty}
        pending={pending}
        className="max-h-[92svh] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle>
            {item ? `Edit target ${item.product_name}` : "Tambah brand"}
          </DialogTitle>
          <DialogDescription>
            Target dan realisasi {year} berlaku untuk seluruh perusahaan.
          </DialogDescription>
        </DialogHeader>
        <form
          id={listId + "-form"}
          className="-mx-3 flex min-w-0 flex-col gap-6 overflow-y-auto px-3 py-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {item ? null : (
              <>
                <Field label="Brand">
                  {(id) => (
                    <>
                      <Input
                        id={id}
                        list={listId}
                        required
                        maxLength={80}
                        value={draft.product_name}
                        aria-invalid={duplicate ? true : undefined}
                        aria-describedby={
                          duplicate ? `${id}-duplicate` : undefined
                        }
                        onChange={(event) =>
                          patch({ product_name: event.target.value })
                        }
                        onBlur={() => {
                          const name = draft.product_name.trim();
                          if (name === "" || draft.aliases !== "") return;
                          patch({
                            aliases: knownAliases(name).join(", "),
                            fy_start: defaultFiscalStart(name, year),
                          });
                        }}
                      />
                      <datalist id={listId}>
                        {names.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                      {duplicate ? (
                        <p
                          id={`${id}-duplicate`}
                          className="text-destructive text-xs"
                        >
                          Brand ini sudah terdaftar sebagai{" "}
                          {duplicate.product_name}. Edit targetnya di daftar
                          brand.
                        </p>
                      ) : null}
                    </>
                  )}
                </Field>
                <Field label="Mata Uang">
                  {(id) => (
                    <Select
                      value={draft.currency}
                      onValueChange={(value) =>
                        patch({ currency: value as DealCurrency })
                      }
                    >
                      <SelectTrigger id={id} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="USD">USD</SelectItem>
                        <SelectItem value="IDR">IDR</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </Field>
              </>
            )}
            <Field label="Tier">
              {(id) => (
                <Select
                  value={draft.tier === null ? NO_TIER : String(draft.tier)}
                  onValueChange={(value) =>
                    patch({ tier: value === NO_TIER ? null : Number(value) })
                  }
                >
                  <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_TIER}>Belum diatur</SelectItem>
                    <SelectItem value="1">Tier 1</SelectItem>
                    <SelectItem value="2">Tier 2</SelectItem>
                    <SelectItem value="3">Tier 3</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Awal FY Principal">
              {(id) => (
                <Input
                  id={id}
                  type="month"
                  min="2019-01"
                  max="2101-12"
                  value={draft.fy_start}
                  onChange={(event) => patch({ fy_start: event.target.value })}
                />
              )}
            </Field>
            <Field
              label="Target Tahunan"
              hint="Target tahunan dibagi rata ke 12 bulan."
            >
              {(id) => (
                <MoneyInput
                  id={id}
                  currency={draft.currency}
                  value={sum(draft.months)}
                  onChange={(value) => patch({ months: splitEvenly(value) })}
                />
              )}
            </Field>
          </div>
          <Disclosure
            label="Realisasi, Kurs Khusus, dan Nama Lain"
            open={!rateValid}
          >
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field
                label="YTD Principal"
                hint="Kosongkan untuk menggunakan total Laporan DQ tahun fiskal ini."
              >
                {(id) => (
                  <MoneyInput
                    id={id}
                    currency={draft.currency}
                    value={draft.principal_ytd}
                    onChange={(value) => patch({ principal_ytd: value })}
                  />
                )}
              </Field>
              <Field
                label={`Realisasi ${year - 1}`}
                hint="Kosongkan untuk menggunakan data tahun lalu."
              >
                {(id) => (
                  <MoneyInput
                    id={id}
                    currency={draft.currency}
                    value={draft.previous_actual}
                    onChange={(value) => patch({ previous_actual: value })}
                  />
                )}
              </Field>
              <Field
                label="Kurs Khusus (1 USD)"
                hint={
                  rateValid
                    ? yearRate === null
                      ? "Berlaku setelah kurs tahunan diisi."
                      : `Kurs tahunan Rp${formatNumber(yearRate)}.`
                    : `Kurs harus antara ${formatNumber(USD_IDR_MIN)} dan ${formatNumber(USD_IDR_MAX)}.`
                }
              >
                {(id) => (
                  <MoneyInput
                    id={id}
                    value={draft.usd_idr_rate}
                    invalid={!rateValid}
                    onChange={(value) => patch({ usd_idr_rate: value })}
                  />
                )}
              </Field>
              <Field label="Nama Lain" hint="Pisahkan nama dengan koma.">
                {(id) => (
                  <Input
                    id={id}
                    value={draft.aliases}
                    onChange={(event) => patch({ aliases: event.target.value })}
                  />
                )}
              </Field>
            </div>
          </Disclosure>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-medium text-sm">Per Bulan</legend>
            <div className="grid grid-cols-2 items-center gap-x-2 gap-y-2 max-sm:[&_input]:px-2 sm:grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-x-3">
              <span className="hidden sm:block" />
              <span className="text-right text-muted-foreground text-xs">
                Target
              </span>
              <span className="text-right text-muted-foreground text-xs">
                Realisasi (Laporan DQ)
              </span>
              {MONTH_LABELS.map((month, index) => (
                <MonthInputs
                  key={month}
                  month={month}
                  currency={draft.currency}
                  target={draft.months[index] ?? 0}
                  actual={draft.actuals[index] ?? 0}
                  onTarget={(value) => setMonth("months", index, value)}
                  onActual={(value) => setMonth("actuals", index, value)}
                />
              ))}
              <span className="font-medium text-sm max-sm:col-span-2">
                Total
              </span>
              <span className="break-words text-right font-medium text-sm tabular-nums sm:px-3">
                {formatDealValue(sum(draft.months), draft.currency)}
              </span>
              <span className="break-words text-right font-medium text-sm tabular-nums sm:px-3">
                {formatDealValue(sum(draft.actuals), draft.currency)}
              </span>
            </div>
          </fieldset>
        </form>
        <DialogFooter className="flex-row flex-wrap justify-end max-sm:[&_button]:px-3">
          {item ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive sm:mr-auto"
              disabled={pending}
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
              Hapus target
            </Button>
          ) : null}
          <Button
            aria-busy={save.isPending}
            form={listId + "-form"}
            type="submit"
            disabled={!canSave}
          >
            <SaveLabel
              pending={save.isPending}
              saved={false}
              label="Simpan target"
            />
          </Button>
        </DialogFooter>
      </FormDialog>
      <ConfirmDialog
        open={deleting}
        onOpenChange={(next) => {
          if (!remove.isPending) setDeleting(next);
        }}
        title={`Hapus target ${item?.product_name ?? ""} ${year}?`}
        description="Target, realisasi bulanan, dan data tahun fiskal brand ini akan dihapus untuk tahun yang dipilih."
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (item) remove.mutate(item.id);
        }}
      />
    </>
  );
}

function MonthInputs({
  month,
  currency,
  target,
  actual,
  onTarget,
  onActual,
}: {
  month: string;
  currency: DealCurrency;
  target: number;
  actual: number;
  onTarget: (value: number) => void;
  onActual: (value: number) => void;
}) {
  const id = useId();
  return (
    <>
      <span className="text-sm max-sm:col-span-2">{month}</span>
      <div className="min-w-0">
        <label htmlFor={`${id}-target`} className="sr-only">
          Target {month}
        </label>
        <MoneyInput
          id={`${id}-target`}
          currency={currency}
          value={target}
          onChange={onTarget}
        />
      </div>
      <div className="min-w-0">
        <label htmlFor={`${id}-actual`} className="sr-only">
          Realisasi {month}
        </label>
        <MoneyInput
          id={`${id}-actual`}
          currency={currency}
          value={actual}
          onChange={onActual}
        />
      </div>
    </>
  );
}
