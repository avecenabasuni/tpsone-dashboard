import { zodResolver } from "@hookform/resolvers/zod";
import { todayJakarta } from "@shared/dates";
import type { ActivityUpdateInput } from "@shared/schemas/activity";
import { isoDateSchema } from "@shared/schemas/common";
import type { ActivityView } from "@shared/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { activityLabel } from "@/lib/activity-label";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import type { EntityOption } from "./entity-combobox";
import { applyServerError, FormField } from "./form-field";
import { ActivityTypeCombobox } from "./master-comboboxes";
import { ActivityProjectField } from "./project-select";

const FIELDS = ["type_id", "date", "summary"] as const;

const formSchema = z.object({
  project_id: z.string(),
  type_id: z.string().min(1, { error: "Pilih atau tambah tipe aktivitas." }),
  date: isoDateSchema,
  summary: z
    .string()
    .trim()
    .min(1, { error: "Ringkasan wajib diisi." })
    .max(2000, { error: "Ringkasan maks 2.000 karakter." }),
});

type FormValues = z.infer<typeof formSchema>;

/** Form ubah aktivitas. Personnel tidak bisa diubah. Validasi akhir di server. */
export function ActivityEditDialog({
  activity,
  open,
  onOpenChange,
}: {
  activity: ActivityView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [type, setType] = useState<EntityOption | null>({
    id: activity.type.id,
    label: activityLabel(activity.type.name),
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      project_id: activity.project_id ?? "",
      type_id: activity.type.id,
      date: activity.date,
      summary: activity.summary,
    },
  });
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitted },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const json: ActivityUpdateInput = {
        project_id:
          values.project_id === (activity.project_id ?? "")
            ? undefined
            : values.project_id || null,
        type_id: values.type_id,
        date: values.date,
        summary: values.summary,
      };
      return unwrap(
        api.api.activities[":id"].$patch({
          param: { id: activity.id },
          json,
        }),
      );
    },
    onSuccess: async () => {
      toast.success("Aktivitas diperbarui.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.activities.all,
      });
      onOpenChange(false);
    },
    onError: (error) => applyServerError(error, setError, FIELDS, true),
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
      className="max-h-[90svh] overflow-y-auto sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>Ubah aktivitas</DialogTitle>
        <DialogDescription>
          Anggota tim yang mencatat aktivitas tidak bisa diubah.
        </DialogDescription>
      </DialogHeader>
      <form
        id="activity-edit-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit((values) => {
          if (!mutation.isPending) mutation.mutate(values);
        })}
      >
        <FormField id="ae-type" label="Tipe" error={errors.type_id?.message}>
          <ActivityTypeCombobox
            id="ae-type"
            value={type}
            invalid={errors.type_id !== undefined}
            onChange={(option) => {
              setType(option);
              setValue("type_id", option?.id ?? "", {
                shouldDirty: true,
                shouldValidate: isSubmitted,
              });
            }}
          />
        </FormField>

        <FormField id="ae-date" label="Tanggal" error={errors.date?.message}>
          <Controller
            control={form.control}
            name="date"
            render={({ field }) => (
              <DateInput
                id="ae-date"
                max={todayJakarta()}
                value={field.value}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
              />
            )}
          />
        </FormField>

        <Controller
          control={form.control}
          name="project_id"
          render={({ field }) => (
            <ActivityProjectField
              value={field.value}
              onChange={field.onChange}
              tenantId={activity.tenant.id}
              fallback={activity.project_name}
            />
          )}
        />
        <FormField
          id="ae-summary"
          label="Ringkasan"
          error={errors.summary?.message}
          className="sm:col-span-2"
        >
          <Textarea id="ae-summary" rows={4} {...register("summary")} />
        </FormField>
        {errors.root?.server?.message && (
          <p
            role="alert"
            className="col-span-full text-sm text-destructive"
            ref={(node) => {
              node?.scrollIntoView({ block: "nearest" });
            }}
          >
            {errors.root.server.message}
          </p>
        )}
      </form>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          type="submit"
          aria-busy={mutation.isPending}
          form="activity-edit-form"
          disabled={mutation.isPending}
        >
          Simpan
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

/** Konfirmasi hapus aktivitas. Dirender hanya saat aktivitas akan dihapus. */
export function ActivityDeleteDialog({
  activity,
  onClose,
}: {
  activity: ActivityView;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: () =>
      unwrap(api.api.activities[":id"].$delete({ param: { id: activity.id } })),
    onSuccess: async () => {
      toast.success("Aktivitas dihapus.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.activities.all,
      });
      onClose();
    },
    onError: toastApiError,
  });

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Hapus aktivitas ini?"
      description="Aktivitas ini dihapus permanen."
      confirmLabel="Hapus"
      destructive
      pending={remove.isPending}
      onConfirm={() => remove.mutate()}
    />
  );
}
