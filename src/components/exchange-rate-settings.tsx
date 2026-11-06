import { zodResolver } from "@hookform/resolvers/zod";
import { formatRupiah } from "@shared/format";
import {
  type SettingsUpdateInput,
  settingsUpdateSchema,
  USD_IDR_RATE_DEFAULT,
  USD_IDR_RATE_MAX,
  USD_IDR_RATE_MIN,
} from "@shared/schemas/settings";
import type { SettingsView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { settingsQueryOptions } from "@/lib/settings";

/**
 * Kurs acuan rupiah per 1 USD. Hanya informasi di tooltip deal value form
 * project. Mengubah kurs tidak mengubah deal value yang sudah tersimpan.
 */
export function ExchangeRateSettings() {
  const queryClient = useQueryClient();
  const query = useQuery(settingsQueryOptions);

  const form = useForm<SettingsUpdateInput>({
    resolver: zodResolver(settingsUpdateSchema),
    defaultValues: { usd_idr_rate: USD_IDR_RATE_DEFAULT },
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = form;

  useEffect(() => {
    if (query.data) {
      reset({ usd_idr_rate: query.data.usd_idr_rate });
    }
  }, [query.data, reset]);

  const mutation = useMutation({
    mutationFn: (values: SettingsUpdateInput) =>
      unwrap(api.api.settings.$patch({ json: values })),
    onSuccess: (saved: SettingsView) => {
      queryClient.setQueryData(queryKeys.settings.all, saved);
      toast.success("Kurs disimpan.");
    },
    onError: toastApiError,
  });

  if (query.isPending) {
    return <Skeleton className="h-32 max-w-md" />;
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  return (
    <form
      className="flex max-w-md flex-col gap-4"
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <p className="text-muted-foreground text-sm">
        Deal value diisi dalam USD. Kurs ini tampil sebagai tooltip di form
        project untuk membantu staff mengonversi quote rupiah. Mengubah kurs
        tidak mengubah deal value yang sudah tersimpan.
      </p>
      <div className="flex flex-col gap-1">
        <label className="font-medium text-sm" htmlFor="usd-idr-rate">
          Kurs 1 USD (rupiah)
        </label>
        <Input
          id="usd-idr-rate"
          type="number"
          inputMode="numeric"
          min={USD_IDR_RATE_MIN}
          max={USD_IDR_RATE_MAX}
          {...register("usd_idr_rate", { valueAsNumber: true })}
        />
        {errors.usd_idr_rate ? (
          <p className="text-destructive text-xs">
            {errors.usd_idr_rate.message}
          </p>
        ) : (
          <p className="text-muted-foreground text-xs">
            Saat ini: 1 USD = {formatRupiah(query.data.usd_idr_rate)}
          </p>
        )}
      </div>
      <div>
        <Button type="submit" disabled={!isDirty || mutation.isPending}>
          Simpan kurs
        </Button>
      </div>
    </form>
  );
}
