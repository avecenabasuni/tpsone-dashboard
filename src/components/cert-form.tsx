import { zodResolver } from "@hookform/resolvers/zod";
import { todayJakarta } from "@shared/dates";
import {
  CERTIFICATION_KINDS,
  CERTIFICATION_ONLY_STATUSES,
  type CertificationCreateInput,
  type CertificationStatus,
  FINISHED_STATUSES,
  ISSUER_MAX,
  KIND_LABELS,
  NAME_MAX,
  STATUS_LABELS,
  TRAINING_STATUSES,
} from "@shared/schemas/certification";
import { isoDateSchema } from "@shared/schemas/common";
import type { CertificationView, MeResponse } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { certificationIssuersQueryOptions } from "@/lib/certifications";
import { personnelQueryOptions, productsQueryOptions } from "@/lib/master-data";
import { canAssignTo } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";
import { applyServerError, FormField } from "./form-field";
import { IssuerCombobox } from "./issuer-combobox";

/** Nilai pilihan kosong. Radix Select tidak menerima string kosong sebagai nilai. */
const NONE = "none";

const FIELDS = [
  "personnel_id",
  "kind",
  "issuer",
  "product_id",
  "name",
  "status",
  "date",
  "expiry",
] as const;

/**
 * Validasi tingkat UI. Aturan tipe-status, expiry, dan tanggal selesai dicek di
 * sini untuk umpan balik cepat, dan diulang di server (sumber kebenaran).
 */
const formSchema = z
  .object({
    personnel_id: z.string(),
    kind: z.enum(CERTIFICATION_KINDS, { error: "Pilih tipe." }),
    status: z.string().min(1, { error: "Pilih status." }),
    issuer: z
      .string()
      .trim()
      .min(1, { error: "Penerbit wajib diisi." })
      .max(ISSUER_MAX, { error: `Penerbit maks ${ISSUER_MAX} karakter.` }),
    name: z
      .string()
      .trim()
      .min(1, { error: "Nama wajib diisi." })
      .max(NAME_MAX, { error: `Nama maks ${NAME_MAX} karakter.` }),
    product_id: z.string(),
    date: isoDateSchema,
    expiry: z.string(),
  })
  .superRefine((value, ctx) => {
    const allowed: readonly string[] =
      value.kind === "training"
        ? TRAINING_STATUSES
        : CERTIFICATION_ONLY_STATUSES;
    if (!allowed.includes(value.status)) {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Status tidak sesuai tipe.",
      });
    }
    if (
      (FINISHED_STATUSES as readonly string[]).includes(value.status) &&
      value.date > todayJakarta()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["date"],
        message: "Tanggal tidak boleh di masa depan untuk status selesai.",
      });
    }
    if (value.expiry !== "" && value.expiry <= value.date) {
      ctx.addIssue({
        code: "custom",
        path: ["expiry"],
        message: "Masa berlaku harus berakhir setelah tanggal kegiatan.",
      });
    }
  });

type FormValues = z.infer<typeof formSchema>;

function defaultsFor(
  cert: CertificationView | null,
  selfId: string,
): FormValues {
  return {
    personnel_id: cert?.personnel.id ?? selfId,
    kind: cert?.kind ?? "training",
    status: cert?.status ?? "planned",
    issuer: cert?.issuer ?? "",
    name: cert?.name ?? "",
    product_id: cert?.product?.id ?? "",
    date: cert?.date ?? todayJakarta(),
    expiry: cert?.expiry ?? "",
  };
}

/**
 * Form training atau sertifikasi. Status pilihan mengikuti tipe. Manager dan
 * admin memilih personnel, sedangkan staff selalu mencatat untuk dirinya.
 * Penerbit memakai daftar saran dari penerbit yang sudah pernah dipakai.
 */
export function CertFormDialog({
  open,
  onOpenChange,
  certification,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` untuk data baru. */
  certification: CertificationView | null;
  me: MeResponse;
}) {
  const queryClient = useQueryClient();
  const canPickPersonnel = me.permissions.manageTeamRecords;
  const personnel = useQuery({
    ...personnelQueryOptions(false),
    enabled: open && canPickPersonnel,
  });
  const products = useQuery({ ...productsQueryOptions(true), enabled: open });
  const issuers = useQuery({
    ...certificationIssuersQueryOptions,
    enabled: open,
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: defaultsFor(certification, me.actor.personnelId),
  });
  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = form;
  const kind = watch("kind");
  const statusOptions: readonly CertificationStatus[] =
    kind === "training" ? TRAINING_STATUSES : CERTIFICATION_ONLY_STATUSES;

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const body = {
        kind: values.kind,
        issuer: values.issuer,
        name: values.name,
        status: values.status as CertificationStatus,
        date: values.date,
        product_id: values.product_id || null,
        expiry: values.expiry || null,
      };
      return certification
        ? unwrap(
            api.api.certifications[":id"].$patch({
              param: { id: certification.id },
              json: body,
            }),
          )
        : unwrap(
            api.api.certifications.$post({
              json: {
                ...body,
                personnel_id: canPickPersonnel
                  ? values.personnel_id
                  : undefined,
              } as CertificationCreateInput,
            }),
          );
    },
    onSuccess: async () => {
      toast.success(certification ? "Data diperbarui." : "Data dicatat.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.certifications.all,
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
      className="max-h-[90svh] overflow-y-auto sm:max-w-xl"
    >
      <DialogHeader>
        <DialogTitle>
          {certification ? "Ubah" : "Tambah"}{" "}
          {kind === "training" ? "pelatihan" : "sertifikasi"}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Isi rincian pelatihan atau sertifikasi anggota tim.
        </DialogDescription>
      </DialogHeader>
      <form
        id="cert-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit((values) => {
          if (!mutation.isPending) mutation.mutate(values);
        })}
      >
        {certification ? (
          // TPS tidak bisa dipindah lewat edit (PATCH tidak menerima personnel_id).
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="font-medium text-sm">Nama</span>
            <p className="text-sm">{certification.personnel.full_name}</p>
          </div>
        ) : canPickPersonnel ? (
          <FormField
            id="cf-personnel"
            label="Anggota Tim"
            error={errors.personnel_id?.message}
            className="sm:col-span-2"
          >
            <Controller
              control={control}
              name="personnel_id"
              render={({ field }) => (
                <Select
                  // Kosong = placeholder (NONE bukan salah satu pilihan).
                  value={field.value ?? ""}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger id="cf-personnel" className="w-full">
                    <SelectValue placeholder="Pilih anggota tim" />
                  </SelectTrigger>
                  <SelectContent>
                    {(personnel.data ?? [])
                      .filter((person) => canAssignTo(me, person.id))
                      .map((person) => (
                        <SelectItem key={person.id} value={person.id}>
                          {person.full_name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        ) : null}

        <FormField id="cf-kind" label="Tipe" error={errors.kind?.message}>
          <Controller
            control={control}
            name="kind"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={(next) => {
                  field.onChange(next);
                  const allowed: readonly string[] =
                    next === "training"
                      ? TRAINING_STATUSES
                      : CERTIFICATION_ONLY_STATUSES;
                  if (!allowed.includes(watch("status"))) {
                    setValue("status", allowed[0] ?? "planned");
                  }
                }}
              >
                <SelectTrigger id="cf-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CERTIFICATION_KINDS.map((item) => (
                    <SelectItem key={item} value={item}>
                      {KIND_LABELS[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>

        <FormField id="cf-status" label="Status" error={errors.status?.message}>
          <Controller
            control={control}
            name="status"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="cf-status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((item) => (
                    <SelectItem key={item} value={item}>
                      {STATUS_LABELS[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>

        <FormField
          id="cf-name"
          label="Nama"
          error={errors.name?.message}
          className="sm:col-span-2"
        >
          <Input id="cf-name" {...register("name")} />
        </FormField>

        <FormField
          id="cf-issuer"
          label="Penerbit"
          error={errors.issuer?.message}
        >
          <Controller
            control={control}
            name="issuer"
            render={({ field }) => (
              <IssuerCombobox
                id="cf-issuer"
                value={field.value}
                onChange={field.onChange}
                options={issuers.data ?? []}
                invalid={errors.issuer !== undefined}
              />
            )}
          />
        </FormField>

        <FormField
          id="cf-product"
          label="Produk (opsional)"
          error={errors.product_id?.message}
        >
          <Controller
            control={control}
            name="product_id"
            render={({ field }) => (
              <Select
                value={field.value || NONE}
                onValueChange={(next) =>
                  field.onChange(next === NONE ? "" : next)
                }
              >
                <SelectTrigger id="cf-product" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Tanpa produk</SelectItem>
                  {(products.data ?? []).map((product) => (
                    <SelectItem key={product.id} value={product.id}>
                      {product.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>

        <FormField id="cf-date" label="Tanggal" error={errors.date?.message}>
          <Controller
            control={control}
            name="date"
            render={({ field }) => (
              <DateInput
                id="cf-date"
                max={todayJakarta()}
                value={field.value}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
              />
            )}
          />
        </FormField>

        <FormField
          id="cf-expiry"
          label="Berlaku Hingga (opsional)"
          error={errors.expiry?.message}
        >
          <Controller
            control={control}
            name="expiry"
            render={({ field }) => (
              <DateInput
                id="cf-expiry"
                value={field.value ?? ""}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                ref={field.ref}
              />
            )}
          />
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
      <DialogFooter className="flex-row flex-wrap justify-end max-sm:[&>button]:px-3">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          type="submit"
          aria-busy={mutation.isPending}
          form="cert-form"
          disabled={mutation.isPending}
        >
          {certification
            ? "Simpan perubahan"
            : kind === "training"
              ? "Simpan pelatihan"
              : "Simpan sertifikasi"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}
