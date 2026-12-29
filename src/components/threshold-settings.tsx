import { zodResolver } from "@hookform/resolvers/zod";
import {
  type SettingsUpdateInput,
  settingsUpdateSchema,
} from "@shared/schemas/settings";
import type { SettingsView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { InfoHint } from "@/components/info-hint";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { settingsQueryOptions } from "@/lib/settings";

/** Ambang aging untuk warna merah di Funnel. Hanya admin yang bisa mengubah. */
export function ThresholdSettings() {
  const queryClient = useQueryClient();
  const query = useQuery(settingsQueryOptions);

  const form = useForm<SettingsUpdateInput>({
    resolver: zodResolver(settingsUpdateSchema),
    defaultValues: { stale_days: 14, poc_warn_days: 30 },
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = form;

  useEffect(() => {
    if (query.data) {
      reset({
        stale_days: query.data.stale_days,
        poc_warn_days: query.data.poc_warn_days,
      });
    }
  }, [query.data, reset]);

  const mutation = useMutation({
    mutationFn: (values: SettingsUpdateInput) =>
      unwrap(api.api.settings.$patch({ json: values })),
    onSuccess: async (saved: SettingsView) => {
      queryClient.setQueryData(queryKeys.settings.all, saved);
      // Angka turunan di Funnel ikut berubah, jadi daftar project dimuat ulang.
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      toast.success("Ambang disimpan.");
    },
    onError: toastApiError,
  });

  if (query.isPending) {
    return <Skeleton className="h-40 w-full" />;
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  return (
    <form
      className="flex w-full flex-col gap-4"
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <div className="flex min-w-0 items-center gap-1">
        <h2 className="font-medium">Ambang Peringatan Organisasi</h2>
        <InfoHint label="Tentang Ambang Peringatan Organisasi">
          Funnel menandai project aktif yang belum diperbarui dan POC yang masih
          berjalan jika melewati batas hari masing-masing.
        </InfoHint>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label className="font-medium text-sm" htmlFor="stale-days">
            Ambang Project Perlu Diupdate (hari)
          </label>
          <Input
            id="stale-days"
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            {...register("stale_days", { valueAsNumber: true })}
          />
          {errors.stale_days ? (
            <p className="text-destructive text-xs">
              {errors.stale_days.message}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          <label className="font-medium text-sm" htmlFor="poc-warn-days">
            Ambang POC Terlalu Lama (hari)
          </label>
          <Input
            id="poc-warn-days"
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            {...register("poc_warn_days", { valueAsNumber: true })}
          />
          {errors.poc_warn_days ? (
            <p className="text-destructive text-xs">
              {errors.poc_warn_days.message}
            </p>
          ) : null}
        </div>
      </div>
      <div>
        <Button type="submit" disabled={!isDirty || mutation.isPending}>
          Simpan ambang
        </Button>
      </div>
    </form>
  );
}
