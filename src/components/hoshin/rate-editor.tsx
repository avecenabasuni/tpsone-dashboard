import { formatNumber } from "@shared/format";
import { USD_IDR_MAX, USD_IDR_MIN } from "@shared/schemas/targets";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { toast } from "sonner";
import { MoneyInput } from "@/components/money-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";

function rateText(rate: number | null): string {
  return rate === null ? "Kurs belum diatur" : `Kurs Rp${formatNumber(rate)}`;
}

/** Kurs perencanaan USD ke IDR untuk satu tahun. Admin bisa mengubahnya. */
export function RateEditor({
  year,
  rate,
  editable,
}: {
  year: number;
  rate: number | null;
  editable: boolean;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(rate ?? 0);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.targets.rate.$put({
          json: { year, usd_idr_rate: value || null },
        }),
      ),
    onSuccess: async () => {
      toast.success(value ? "Kurs disimpan." : "Kurs dihapus.");
      setOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.targets(year) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
      ]);
    },
    onError: toastApiError,
  });
  if (!editable) {
    return (
      <span className="text-muted-foreground text-sm">{rateText(rate)}</span>
    );
  }
  const valid = value === 0 || (value >= USD_IDR_MIN && value <= USD_IDR_MAX);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setValue(rate ?? 0);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="border-border">
          {rateText(rate)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) save.mutate();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>Kurs 1 USD tahun {year}</Label>
            <MoneyInput
              id={id}
              value={value}
              onChange={setValue}
              invalid={!valid}
            />
            <p className="text-muted-foreground text-xs">
              Dipakai menggabungkan target USD dan deal IDR, di halaman ini dan
              di Dashboard. Brand bisa punya kurs sendiri lewat form targetnya.
              Kosongkan untuk memisahkan keduanya.
            </p>
          </div>
          <Button type="submit" size="sm" disabled={!valid || save.isPending}>
            {save.isPending ? "Menyimpan..." : "Simpan kurs"}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
