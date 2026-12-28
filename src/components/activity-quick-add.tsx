import { zodResolver } from "@hookform/resolvers/zod";
import { todayJakarta } from "@shared/dates";
import type { ActivityCreateInput } from "@shared/schemas/activity";
import { isoDateSchema } from "@shared/schemas/common";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type Ref,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { DateInput, displayDate } from "@/components/ui/date-input";
import { DialogFooter } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { ApiError, apiErrorToastMessage, unwrap } from "@/lib/api-error";
import { personnelQueryOptions } from "@/lib/master-data";
import { canAssignTo, meQueryOptions } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";
import { useTenantField } from "@/lib/tenant-create";

import type { EntityOption } from "./entity-combobox";
import { ActivityTypeCombobox } from "./master-comboboxes";
import { ActivityProjectField } from "./project-select";
import { TenantField } from "./tenant-field";

/** Nilai pilihan kosong. Radix Select tidak menerima string kosong sebagai nilai. */
const NONE = "none";

/** Form quick-add. Validasi akhir tetap di server (`activityCreateSchema`). */
const formSchema = z.object({
  project_id: z.string(),
  personnel_id: z.string(),
  type_id: z.string().min(1, { error: "Pilih atau tambah tipe aktivitas." }),
  date: isoDateSchema,
  summary: z
    .string()
    .trim()
    .min(1, { error: "Ringkasan wajib diisi." })
    .max(2000, { error: "Ringkasan maks 2.000 karakter." }),
});

type FormValues = z.infer<typeof formSchema>;

/**
 * Form catat aktivitas di halaman Aktivitas. Project opsional.
 * Tipe dipilih atau ditambah lewat combobox. Manager dan admin
 * memilih personnel. Staff selalu mencatat atas namanya sendiri di server.
 */
export function ActivityQuickAdd({
  draftRef,
  onDone,
  onDirtyChange,
  onPendingChange,
}: {
  draftRef?: Ref<() => boolean>;
  onDone?: () => void;
  onPendingChange?: (pending: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  // Panel inline dan dialog bisa terbuka bersamaan: id label harus unik.
  const idPrefix = useId();
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions);
  const canPickPersonnel = me.data?.permissions.manageTeamRecords ?? false;
  const tenantField = useTenantField(me.data, "can_create");
  const personnel = useQuery({
    ...personnelQueryOptions(false, tenantField.tenantId ?? undefined),
    enabled: canPickPersonnel,
  });
  const [type, setType] = useState<EntityOption | null>(null);

  const today = todayJakarta();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      project_id: "",
      personnel_id: "",
      type_id: "",
      date: today,
      summary: "",
    },
  });
  const {
    control,
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitted },
  } = form;

  const initialTenant = useRef(tenantField.tenantId);
  const tenantChanged = tenantField.tenantId !== initialTenant.current;
  const dirty = form.formState.isDirty || tenantChanged;
  useLayoutEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Escape can arrive before the parent has received the dirty flag.
  useImperativeHandle(draftRef, () => () => {
    const values = form.getValues();
    return (
      tenantChanged ||
      Object.keys(values).some(
        (key) =>
          values[key as keyof FormValues] !==
          form.formState.defaultValues?.[key as keyof FormValues],
      )
    );
  });

  const [duplicate, setDuplicate] = useState<ActivityCreateInput | null>(null);
  const create = useMutation({
    mutationFn: (payload: ActivityCreateInput) =>
      unwrap(api.api.activities.$post({ json: payload })),
    onSuccess: async () => {
      toast.success("Aktivitas dicatat.");
      reset({ ...form.getValues(), summary: "" });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.activities.all,
      });
      onDone?.();
    },
    onError: (error, input) => {
      if (error instanceof ApiError && error.code === "duplicate_activity")
        setDuplicate(input);
    },
  });

  useLayoutEffect(() => {
    onPendingChange?.(create.isPending);
    return () => onPendingChange?.(false);
  }, [create.isPending, onPendingChange]);

  const onSubmit = (values: FormValues) => {
    if (create.isPending) return;
    create.mutate({
      project_id: values.project_id || undefined,
      tenant_id: tenantField.tenantId ?? undefined,
      personnel_id: values.personnel_id || undefined,
      type_id: values.type_id,
      date: values.date,
      summary: values.summary,
    });
  };

  if (duplicate) {
    return (
      <div className="flex flex-col gap-4">
        <div role="alert">
          <h3 className="font-medium">Aktivitas serupa sudah tercatat</h3>
          <p className="mt-1 break-words text-sm">{duplicate.summary}</p>
          <p className="text-muted-foreground text-xs">
            {displayDate(duplicate.date)}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={create.isPending}
            onClick={() => setDuplicate(null)}
          >
            Kembali
          </Button>
          <Button
            type="button"
            disabled={create.isPending}
            onClick={() =>
              create.mutate(
                { ...duplicate, allow_duplicate: true },
                { onSettled: () => setDuplicate(null) },
              )
            }
          >
            Catat terpisah
          </Button>
        </div>
      </div>
    );
  }
  const save = (
    <Button
      type="submit"
      form={idPrefix}
      aria-busy={create.isPending}
      size={draftRef ? "default" : "sm"}
      disabled={create.isPending}
    >
      Simpan aktivitas
    </Button>
  );
  return (
    <>
      <form
        id={idPrefix}
        className="flex flex-col gap-3"
        onSubmit={handleSubmit(onSubmit)}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {tenantField.visible ? (
            <TenantField
              id={`${idPrefix}-tenant`}
              value={tenantField.tenantId}
              options={tenantField.options}
              className="sm:col-span-2"
              onChange={(next) => {
                if (next === tenantField.tenantId) return;
                tenantField.setTenantId(next);
                setValue("project_id", "", { shouldDirty: true });
                // Personnel milik Tenant sebelumnya tidak berlaku.
                setValue("personnel_id", "", { shouldDirty: true });
              }}
            />
          ) : null}

          {canPickPersonnel ? (
            <div className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-muted-foreground text-xs">Anggota Tim</span>
              <Controller
                control={control}
                name="personnel_id"
                render={({ field }) => (
                  <Select
                    value={field.value || NONE}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger aria-label="Anggota Tim" className="w-full">
                      <SelectValue placeholder="Pilih anggota tim" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE} disabled>
                        Pilih anggota tim
                      </SelectItem>
                      {(personnel.data ?? [])
                        .filter(
                          (person) =>
                            me.data && canAssignTo(me.data, person.id),
                        )
                        .map((person) => (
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
            <label
              className="text-muted-foreground text-xs"
              htmlFor={`${idPrefix}-type`}
            >
              Tipe
            </label>
            <ActivityTypeCombobox
              id={`${idPrefix}-type`}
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
            {errors.type_id ? (
              <p className="text-destructive text-xs">
                {errors.type_id.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label
              className="text-muted-foreground text-xs"
              htmlFor={`${idPrefix}-date`}
            >
              Tanggal
            </label>
            <Controller
              control={control}
              name="date"
              render={({ field }) => (
                <DateInput
                  id={`${idPrefix}-date`}
                  max={today}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                />
              )}
            />
            {errors.date ? (
              <p className="text-destructive text-xs">{errors.date.message}</p>
            ) : null}
          </div>

          <Controller
            control={control}
            name="project_id"
            render={({ field }) => (
              <ActivityProjectField
                value={field.value}
                onChange={field.onChange}
                tenantId={tenantField.tenantId}
              />
            )}
          />
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label
              className="text-muted-foreground text-xs"
              htmlFor={`${idPrefix}-summary`}
            >
              Ringkasan
            </label>
            <Textarea
              id={`${idPrefix}-summary`}
              rows={3}
              placeholder="Contoh: bantu customer konfigurasi fitur di luar scope kontrak"
              {...register("summary")}
            />
            {errors.summary ? (
              <p className="text-destructive text-xs">
                {errors.summary.message}
              </p>
            ) : null}
          </div>
        </div>
        {create.isError &&
          !(
            create.error instanceof ApiError &&
            create.error.code === "duplicate_activity"
          ) && (
            <p role="alert" className="text-destructive text-sm">
              {apiErrorToastMessage(create.error)}
            </p>
          )}
        {!draftRef && <div className="flex justify-end gap-2">{save}</div>}
      </form>
      {draftRef && <DialogFooter>{save}</DialogFooter>}
    </>
  );
}
