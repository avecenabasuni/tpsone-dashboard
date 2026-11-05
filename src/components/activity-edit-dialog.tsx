import { zodResolver } from "@hookform/resolvers/zod";
import { todayJakarta } from "@shared/dates";
import {
  ACTIVITY_TYPE_LABELS,
  ACTIVITY_TYPES,
  type ActivityUpdateInput,
} from "@shared/schemas/activity";
import { isoDateSchema } from "@shared/schemas/common";
import type { ActivityView } from "@shared/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { useActivityProjectOptions } from "@/hooks/use-activity-project-options";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { applyServerError, FormField } from "./form-field";

/** Nilai pilihan kosong. Radix Select tidak menerima string kosong sebagai nilai. */
const NONE = "none";

const FIELDS = ["type", "date", "summary", "project_id"] as const;

const formSchema = z.object({
  type: z.enum(ACTIVITY_TYPES, { error: "Pilih tipe aktivitas." }),
  date: isoDateSchema,
  summary: z
    .string()
    .trim()
    .min(1, { error: "Ringkasan wajib diisi." })
    .max(2000, { error: "Ringkasan maks 2.000 karakter." }),
  project_id: z.string(),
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
  const projects = useActivityProjectOptions(open);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      type: activity.type,
      date: activity.date,
      summary: activity.summary,
      project_id: activity.project?.id ?? "",
    },
  });
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = form;

  const projectOptions = (projects.data?.items ?? []).map((project) => ({
    id: project.id,
    name: project.customer.name,
  }));
  const currentProject = activity.project;
  if (
    currentProject &&
    !projectOptions.some((option) => option.id === currentProject.id)
  ) {
    projectOptions.push({
      id: currentProject.id,
      name: currentProject.customer_name,
    });
  }

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const json: ActivityUpdateInput = {
        type: values.type,
        date: values.date,
        summary: values.summary,
        project_id: values.project_id || null,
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
      await queryClient.invalidateQueries({
        queryKey: queryKeys.projects.all,
      });
      onOpenChange(false);
    },
    onError: (error) => applyServerError(error, setError, FIELDS),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ubah aktivitas</DialogTitle>
          <DialogDescription>
            Personnel aktivitas tidak bisa diubah.
          </DialogDescription>
        </DialogHeader>
        <form
          id="activity-edit-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
        >
          <FormField id="ae-type" label="Tipe" error={errors.type?.message}>
            <Controller
              control={control}
              name="type"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="ae-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTIVITY_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {ACTIVITY_TYPE_LABELS[type]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>

          <FormField id="ae-date" label="Tanggal" error={errors.date?.message}>
            <Input
              id="ae-date"
              type="date"
              max={todayJakarta()}
              {...register("date")}
            />
          </FormField>

          <FormField
            id="ae-project"
            label="Project"
            error={errors.project_id?.message}
            className="sm:col-span-2"
          >
            <Controller
              control={control}
              name="project_id"
              render={({ field }) => (
                <Select
                  value={field.value || NONE}
                  onValueChange={(next) =>
                    field.onChange(next === NONE ? "" : next)
                  }
                >
                  <SelectTrigger id="ae-project" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Tanpa project</SelectItem>
                    {projectOptions.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>

          <FormField
            id="ae-summary"
            label="Ringkasan"
            error={errors.summary?.message}
            className="sm:col-span-2"
          >
            <Textarea id="ae-summary" rows={4} {...register("summary")} />
          </FormField>
        </form>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="submit"
            form="activity-edit-form"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Menyimpan..." : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
      await queryClient.invalidateQueries({
        queryKey: queryKeys.projects.all,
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
      description="Aktivitas dan link buktinya dihapus permanen."
      confirmLabel="Hapus"
      destructive
      pending={remove.isPending}
      onConfirm={() => remove.mutate()}
    />
  );
}
