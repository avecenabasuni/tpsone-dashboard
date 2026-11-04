import { zodResolver } from "@hookform/resolvers/zod";
import { todayJakarta } from "@shared/dates";
import {
  ACTIVITY_TYPE_LABELS,
  ACTIVITY_TYPES,
  type ActivityCreateInput,
} from "@shared/schemas/activity";
import { isoDateSchema } from "@shared/schemas/common";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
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
import { toastError, unwrap } from "@/lib/api-error";
import { personnelQueryOptions } from "@/lib/master-data";
import { meQueryOptions } from "@/lib/me";
import { projectsQueryOptions } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";

/** Nilai pilihan kosong. Radix Select tidak menerima string kosong sebagai nilai. */
const NONE = "none";

/** Form quick-add. Validasi akhir tetap di server (`activityCreateSchema`). */
const formSchema = z.object({
  personnel_id: z.string(),
  project_id: z.string(),
  type: z.enum(ACTIVITY_TYPES, { error: "Pilih tipe aktivitas." }),
  date: isoDateSchema,
  summary: z
    .string()
    .trim()
    .min(1, { error: "Ringkasan wajib diisi." })
    .max(2000, { error: "Ringkasan maks 2.000 karakter." }),
  evidence_link: z
    .string()
    .trim()
    .max(2000, { error: "Link maks 2.000 karakter." }),
});

type FormValues = z.infer<typeof formSchema>;

/**
 * Form catat aktivitas cepat. Dipakai di drawer project (`projectId` terkunci)
 * dan halaman Aktivitas (project boleh dikosongkan). Manager dan admin memilih
 * personnel. Staff selalu mencatat atas namanya sendiri di server.
 */
export function ActivityQuickAdd({
  projectId,
  onDone,
}: {
  projectId?: string;
  onDone?: () => void;
}) {
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions);
  const canPickPersonnel = me.data?.permissions.manageAllRecords ?? false;
  const personnel = useQuery({
    ...personnelQueryOptions(false),
    enabled: canPickPersonnel,
  });
  const openProjects = useQuery({
    ...projectsQueryOptions({ status: "open" }),
    enabled: projectId === undefined,
  });

  const today = todayJakarta();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      personnel_id: "",
      project_id: "",
      type: "meeting",
      date: today,
      summary: "",
      evidence_link: "",
    },
  });
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = form;

  const create = useMutation({
    mutationFn: (payload: ActivityCreateInput) =>
      unwrap(api.api.activities.$post({ json: payload })),
    onSuccess: async () => {
      toast.success("Aktivitas dicatat.");
      reset({ ...form.getValues(), summary: "", evidence_link: "" });
      // Aktivitas memengaruhi Last Update dan First Activity project.
      await queryClient.invalidateQueries({
        queryKey: queryKeys.activities.all,
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.projects.all,
      });
      onDone?.();
    },
    onError: toastError,
  });

  const onSubmit = (values: FormValues) => {
    const link = values.evidence_link.trim();
    create.mutate({
      personnel_id: values.personnel_id || undefined,
      project_id: projectId ?? (values.project_id || null),
      type: values.type,
      date: values.date,
      summary: values.summary,
      evidence_links: link ? [link] : undefined,
    });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-md border p-3"
      onSubmit={handleSubmit(onSubmit)}
    >
      <div className="grid grid-cols-2 gap-3">
        {canPickPersonnel ? (
          <div className="col-span-2 flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">Personnel</span>
            <Controller
              control={control}
              name="personnel_id"
              render={({ field }) => (
                <Select
                  value={field.value || NONE}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger aria-label="Personnel" className="w-full">
                    <SelectValue placeholder="Pilih personnel" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE} disabled>
                      Pilih personnel
                    </SelectItem>
                    {(personnel.data ?? []).map((person) => (
                      <SelectItem key={person.id} value={person.id}>
                        {person.full_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">Tipe</span>
          <Controller
            control={control}
            name="type"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger aria-label="Tipe aktivitas" className="w-full">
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
        </div>

        <div className="flex flex-col gap-1">
          <label
            className="text-muted-foreground text-xs"
            htmlFor="activity-date"
          >
            Tanggal
          </label>
          <Input
            id="activity-date"
            type="date"
            max={today}
            {...register("date")}
          />
          {errors.date ? (
            <p className="text-destructive text-xs">{errors.date.message}</p>
          ) : null}
        </div>

        {projectId === undefined ? (
          <div className="col-span-2 flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">
              Project (opsional)
            </span>
            <Controller
              control={control}
              name="project_id"
              render={({ field }) => (
                <Select
                  value={field.value || NONE}
                  onValueChange={(value) =>
                    field.onChange(value === NONE ? "" : value)
                  }
                >
                  <SelectTrigger aria-label="Project" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Tanpa project</SelectItem>
                    {(openProjects.data?.items ?? []).map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        {project.customer.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
        ) : null}

        <div className="col-span-2 flex flex-col gap-1">
          <label
            className="text-muted-foreground text-xs"
            htmlFor="activity-summary"
          >
            Ringkasan
          </label>
          <Textarea id="activity-summary" rows={3} {...register("summary")} />
          {errors.summary ? (
            <p className="text-destructive text-xs">{errors.summary.message}</p>
          ) : null}
        </div>

        <div className="col-span-2 flex flex-col gap-1">
          <label
            className="text-muted-foreground text-xs"
            htmlFor="activity-link"
          >
            Link bukti (opsional, https://)
          </label>
          <Input
            id="activity-link"
            type="url"
            placeholder="https://"
            {...register("evidence_link")}
          />
          {errors.evidence_link ? (
            <p className="text-destructive text-xs">
              {errors.evidence_link.message}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="submit" size="sm" disabled={create.isPending}>
          Simpan aktivitas
        </Button>
      </div>
    </form>
  );
}
