import { zodResolver } from "@hookform/resolvers/zod";
import {
  type SettingsUpdateInput,
  settingsUpdateSchema,
  THRESHOLD_DAYS_MAX,
  THRESHOLD_DAYS_MIN,
} from "@shared/schemas/settings";
import type { SettingsView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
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
    return (
      <LoadingBlock label="Memuat ambang peringatan…">
        <Skeleton className="h-56 w-full" />
      </LoadingBlock>
    );
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  return (
    <Card className="@container w-full min-w-0 px-(--panel-space)">
      <h2 className="text-lg font-semibold">Ambang Peringatan Organisasi</h2>
      <form
        className="grid gap-4"
        noValidate
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        {(
          [
            {
              name: "stale_days",
              id: "stale-days",
              label: "Project Tanpa Pembaruan",
              hint: "Funnel menandai project aktif yang belum diperbarui setelah batas waktu ini.",
            },
            {
              name: "poc_warn_days",
              id: "poc-warn-days",
              label: "Durasi POC",
              hint: "Funnel menandai POC yang masih berjalan setelah melewati batas waktu ini.",
            },
          ] as const
        ).map(({ name, id, label, hint }) => {
          const error = errors[name];
          return (
            <div
              key={name}
              className="grid items-center gap-x-6 gap-y-2 @md:grid-cols-[minmax(0,1fr)_10rem]"
            >
              <div className="grid gap-1">
                <label htmlFor={id} className="text-sm font-semibold">
                  {label}
                  <span className="sr-only"> (hari)</span>
                </label>
                <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                  {hint}
                </p>
              </div>
              <div className="relative">
                <Input
                  id={id}
                  type="number"
                  inputMode="numeric"
                  min={THRESHOLD_DAYS_MIN}
                  max={THRESHOLD_DAYS_MAX}
                  readOnly={mutation.isPending}
                  className="pr-14 tabular-nums"
                  aria-invalid={Boolean(error)}
                  aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
                  {...register(name, { valueAsNumber: true })}
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
                >
                  hari
                </span>
              </div>
              {error && (
                <p
                  role="alert"
                  id={`${id}-error`}
                  className="text-xs text-destructive @md:col-span-2 @md:text-right"
                >
                  Masukkan bilangan bulat dari {THRESHOLD_DAYS_MIN} sampai{" "}
                  {THRESHOLD_DAYS_MAX} hari.
                </p>
              )}
            </div>
          );
        })}
        <Button
          type="submit"
          className="w-full @md:w-40 @md:justify-self-end"
          aria-busy={mutation.isPending}
          disabled={!isDirty || mutation.isPending}
        >
          {mutation.isPending ? "Menyimpan…" : "Simpan ambang"}
        </Button>
      </form>
    </Card>
  );
}
