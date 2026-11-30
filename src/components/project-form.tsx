import { zodResolver } from "@hookform/resolvers/zod";
import type { BantKey } from "@shared/bant";
import { formatRupiah } from "@shared/format";
import {
  NOTES_MAX,
  POC_RESULT_LABELS,
  POC_RESULTS,
  type PocResult,
  PROJECT_PRODUCT_MESSAGE,
  projectCreateSchema,
} from "@shared/schemas/project";
import type {
  MeResponse,
  PersonnelProduct,
  ProjectDetailView,
  ProjectView,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Info } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { FormDialog } from "@/components/form-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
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
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { ApiError, errorMessage, toastApiError, unwrap } from "@/lib/api-error";
import {
  divisionsQueryOptions,
  personnelQueryOptions,
} from "@/lib/master-data";
import { projectDetailQueryOptions } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import { settingsQueryOptions } from "@/lib/settings";
import { useTenantField } from "@/lib/tenant-create";
import { BantToggleGroup } from "./bant-toggle-group";
import type { EntityOption } from "./entity-combobox";
import { applyServerError, FormField } from "./form-field";
import { CustomerCombobox, SalesCombobox } from "./master-comboboxes";
import { MoneyInput } from "./money-input";
import { ProductChecklist } from "./product-checklist";
import { StageMultiSelect } from "./stage-multi-select";
import { TenantField } from "./tenant-field";

type FormInput = z.input<typeof projectCreateSchema>;
type FormOutput = z.output<typeof projectCreateSchema>;

const NONE = "__none__";

/**
 * Label deal value dengan ikon info. Tooltip menampilkan kurs acuan dari
 * Settings, karena quote dari vendor biasanya dalam rupiah.
 */
function DealValueLabel({ rate }: { rate: number | undefined }) {
  return (
    <span className="inline-flex items-center gap-1">
      Deal value (USD)
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground"
            aria-label="Info kurs USD"
          >
            <Info className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">
          {rate
            ? `Kurs acuan 1 USD = ${formatRupiah(rate)} (diatur admin di Settings). Bagi quote rupiah dengan kurs ini.`
            : "Kurs acuan sedang dimuat."}
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

const FIELDS = [
  "customer_id",
  "owner_id",
  "product_ids",
  "sales_person_id",
  "sales_division_id",
  "deal_value_usd",
  "bant_budget",
  "bant_authority",
  "bant_need",
  "bant_timeline",
  "poc_start",
  "poc_end",
  "poc_result",
  "stage_keys",
  "notes",
] as const;

function defaultsFor(
  project: ProjectDetailView | null,
  ownerId: string,
): FormInput {
  return {
    customer_id: project?.customer.id ?? "",
    owner_id: project?.owner.id ?? ownerId,
    product_ids: project?.product_ids ?? [],
    // Sales wajib. Project lama tanpa sales harus memilih sales saat diedit.
    sales_person_id: project?.sales_person?.id ?? "",
    sales_division_id: project?.sales_division?.id ?? null,
    deal_value_usd: project?.deal_value_usd ?? 0,
    bant_budget: project?.bant_budget === 25 ? 25 : 0,
    bant_authority: project?.bant_authority === 25 ? 25 : 0,
    bant_need: project?.bant_need === 25 ? 25 : 0,
    bant_timeline: project?.bant_timeline === 25 ? 25 : 0,
    poc_start: project?.poc_start ?? null,
    poc_end: project?.poc_end ?? null,
    poc_result: project?.poc_result ?? null,
    stage_keys: project?.stages.map((stage) => stage.stage) ?? [],
    notes: project?.notes ?? "",
  };
}

/**
 * Form tambah dan edit project (react-hook-form + schema zod bersama).
 * Field pemilik hanya tampil untuk manager dan admin. Pilihan produk berisi
 * produk aktif yang dipegang pemilik, ditambah produk lama project saat edit.
 */
export function ProjectFormDialog({
  open,
  onOpenChange,
  project,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` untuk project baru. */
  project: ProjectView | null;
  me: MeResponse;
}) {
  // Edit membutuhkan daftar stage, yang hanya ada di detail project. Form
  // dibuka setelah detail tersedia, supaya nilai awal checkbox stage benar.
  const detail = useQuery({
    ...projectDetailQueryOptions(project?.id ?? ""),
    enabled: open && project !== null,
  });

  if (open && project !== null && !detail.data) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit project</DialogTitle>
            <DialogDescription>
              {detail.isError
                ? errorMessage(detail.error)
                : "Memuat data project."}
            </DialogDescription>
          </DialogHeader>
          {detail.isError ? null : <Skeleton className="h-40" />}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <ProjectFormContent
      open={open}
      onOpenChange={onOpenChange}
      project={detail.data ?? null}
      me={me}
    />
  );
}

function ProjectFormContent({
  open,
  onOpenChange,
  project,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetailView | null;
  me: MeResponse;
}) {
  const queryClient = useQueryClient();
  const canPickOwner = me.permissions.manageAllRecords;
  const selfId = me.actor.personnelId;
  // Field_Tenant hanya di form tambah. Opsi pemilik dan produk dimuat untuk
  // Tenant yang dipilih di field itu.
  const tenantField = useTenantField(me, "can_create");
  const createTenantId = project
    ? undefined
    : (tenantField.tenantId ?? undefined);
  const { data: personnel = [] } = useQuery({
    ...personnelQueryOptions(false, createTenantId),
    enabled: open,
  });
  const { data: divisions = [] } = useQuery({
    ...divisionsQueryOptions,
    enabled: open,
  });
  const staffOptions = personnel.filter((p) => p.role === "staff");
  const defaultOwner =
    project?.owner.id ?? (me.actor.role === "staff" ? selfId : "");

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(projectCreateSchema),
    defaultValues: defaultsFor(project, defaultOwner),
  });
  const { control, handleSubmit, reset, setError, setValue, register } = form;
  const errors = form.formState.errors;
  const [customer, setCustomer] = useState<EntityOption | null>(null);
  const [sales, setSales] = useState<EntityOption | null>(null);

  useEffect(() => {
    if (!open) return;
    reset(defaultsFor(project, defaultOwner));
    setCustomer(
      project
        ? { id: project.customer.id, label: project.customer.name }
        : null,
    );
    setSales(
      project?.sales_person
        ? {
            id: project.sales_person.id,
            label: project.sales_person.name,
            hint: project.sales_division?.code,
          }
        : null,
    );
  }, [open, project, defaultOwner, reset]);

  const ownerId = useWatch({ control, name: "owner_id" }) ?? "";
  const dealValue = useWatch({ control, name: "deal_value_usd" }) ?? 0;
  const { data: settings } = useQuery({
    ...settingsQueryOptions,
    enabled: open,
  });
  const usdIdrRate = settings?.usd_idr_rate;
  const bant = useWatch({
    control,
    name: ["bant_budget", "bant_authority", "bant_need", "bant_timeline"],
  });

  // Produk aktif yang dipegang pemilik, ditambah produk lama project yang
  // sudah tidak dipegang (boleh dipertahankan, tidak bisa dipilih ulang).
  const { productChoices, legacyIds } = useMemo(() => {
    const owner = personnel.find((p) => p.id === ownerId);
    const held: PersonnelProduct[] = (owner?.products ?? []).filter(
      (p) => p.active,
    );
    const heldIds = new Set(held.map((p) => p.id));
    const legacy = (project?.products ?? []).filter((p) => !heldIds.has(p.id));
    return {
      productChoices: [...held, ...legacy],
      legacyIds: new Set(legacy.map((p) => p.id)),
    };
  }, [personnel, ownerId, project]);

  const mutation = useMutation({
    mutationFn: (values: FormOutput) => {
      const body = canPickOwner ? values : { ...values, owner_id: undefined };
      return project
        ? unwrap(
            api.api.projects[":id"].$patch({
              param: { id: project.id },
              json: body,
            }),
          )
        : unwrap(
            api.api.projects.$post({
              json: { ...body, tenant_id: createTenantId },
            }),
          );
    },
    onSuccess: async (saved) => {
      toast.success(
        project
          ? `Project ${saved.customer.name} diperbarui.`
          : `Project ${saved.customer.name} dibuat.`,
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      onOpenChange(false);
    },
    onError: (error) => {
      // Konflik stage (409) menjelaskan alasannya di toast, bukan di field.
      if (error instanceof ApiError && error.status === 409) {
        toastApiError(error);
        return;
      }
      applyServerError(error, setError, FIELDS);
    },
  });

  const ownerHasNoProducts =
    ownerId !== "" && productChoices.length === 0 && personnel.length > 0;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
      className="max-h-[90svh] overflow-y-auto sm:max-w-2xl"
    >
      <DialogHeader>
        <DialogTitle>{project ? "Edit project" : "Tambah project"}</DialogTitle>
        <DialogDescription>
          Customer dan sales bisa dicari atau ditambahkan langsung.
        </DialogDescription>
      </DialogHeader>
      <form
        id="project-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        {!project && tenantField.visible ? (
          <TenantField
            id="pf-tenant"
            value={tenantField.tenantId}
            options={tenantField.options}
            className="sm:col-span-2"
            onChange={(next) => {
              if (next === tenantField.tenantId) return;
              tenantField.setTenantId(next);
              // Pemilik dan produk milik Tenant sebelumnya tidak berlaku.
              setValue("owner_id", defaultOwner, { shouldDirty: true });
              setValue("product_ids", [], { shouldDirty: true });
            }}
          />
        ) : null}

        {canPickOwner ? (
          <FormField
            id="pf-owner"
            label="Pemilik (TPS)"
            error={errors.owner_id?.message}
            className="sm:col-span-2"
          >
            <Controller
              control={control}
              name="owner_id"
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={(next) => {
                    field.onChange(next);
                    // Produk baru wajib dipegang pemilik baru.
                    if (!project) setValue("product_ids", []);
                  }}
                >
                  <SelectTrigger id="pf-owner" className="w-full">
                    <SelectValue placeholder="Pilih staff pemilik project" />
                  </SelectTrigger>
                  <SelectContent>
                    {staffOptions.map((person) => (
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

        <FormField
          id="pf-customer"
          label="Customer"
          error={errors.customer_id?.message}
          className="sm:col-span-2"
        >
          <CustomerCombobox
            id="pf-customer"
            value={customer}
            invalid={errors.customer_id !== undefined}
            onChange={(option) => {
              setCustomer(option);
              setValue("customer_id", option?.id ?? "", {
                shouldDirty: true,
                shouldValidate: form.formState.isSubmitted,
              });
            }}
          />
        </FormField>

        <FormField
          label="Produk"
          error={errors.product_ids?.message}
          hint="Bundle jika 2 produk atau lebih."
          className="sm:col-span-2"
        >
          {ownerId === "" ? (
            <p className="text-muted-foreground text-sm">
              Pilih pemilik terlebih dahulu.
            </p>
          ) : ownerHasNoProducts ? (
            <Alert>
              <AlertDescription>
                {PROJECT_PRODUCT_MESSAGE} Pemilik belum memegang produk aktif.{" "}
                {me.permissions.manageProducts ? (
                  <Link to="/team" className="underline">
                    Atur produk di halaman Tim
                  </Link>
                ) : (
                  "Minta manager mengatur produk Anda."
                )}
              </AlertDescription>
            </Alert>
          ) : (
            <Controller
              control={control}
              name="product_ids"
              render={({ field }) => (
                <ProductChecklist
                  idPrefix="pf-product"
                  products={productChoices}
                  legacyIds={legacyIds}
                  value={field.value ?? []}
                  onChange={field.onChange}
                />
              )}
            />
          )}
        </FormField>

        <FormField
          id="pf-sales"
          label="Sales"
          error={errors.sales_person_id?.message}
        >
          <SalesCombobox
            id="pf-sales"
            value={sales}
            onChange={(option) => {
              setSales(option);
              setValue("sales_person_id", option?.id ?? "", {
                shouldDirty: true,
                shouldValidate: form.formState.isSubmitted,
              });
              // Divisi project mengikuti divisi sales, tetap bisa diubah.
              if (option) setValue("sales_division_id", option.divisionId);
            }}
          />
        </FormField>

        <FormField
          id="pf-division"
          label="Divisi"
          error={errors.sales_division_id?.message}
        >
          <Controller
            control={control}
            name="sales_division_id"
            render={({ field }) => (
              <Select
                value={field.value ?? NONE}
                onValueChange={(next) =>
                  field.onChange(next === NONE ? null : next)
                }
              >
                <SelectTrigger id="pf-division" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Tanpa divisi</SelectItem>
                  {divisions.map((division) => (
                    <SelectItem key={division.id} value={division.id}>
                      {division.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>

        <FormField
          id="pf-deal"
          label={<DealValueLabel rate={usdIdrRate} />}
          error={errors.deal_value_usd?.message}
          hint={
            usdIdrRate && dealValue > 0
              ? `≈ ${formatRupiah(dealValue * usdIdrRate)}`
              : undefined
          }
        >
          <Controller
            control={control}
            name="deal_value_usd"
            render={({ field }) => (
              <MoneyInput
                id="pf-deal"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                invalid={errors.deal_value_usd !== undefined}
              />
            )}
          />
        </FormField>

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Separator className="my-1" />
          <span className="font-medium text-sm">BANT</span>
          <BantToggleGroup
            value={{
              bant_budget: bant[0] ?? 0,
              bant_authority: bant[1] ?? 0,
              bant_need: bant[2] ?? 0,
              bant_timeline: bant[3] ?? 0,
            }}
            onChange={(key: BantKey, score) =>
              setValue(key, score, { shouldDirty: true })
            }
          />
          <Separator className="my-1" />
        </div>

        <FormField
          id="pf-stages"
          label="Stage"
          error={errors.stage_keys?.message}
          hint="Stage yang baru dicentang dicatat hari ini. Stage yang dilepas dihapus dari riwayat."
          className="sm:col-span-2"
        >
          <Controller
            control={control}
            name="stage_keys"
            render={({ field }) => (
              <StageMultiSelect
                id="pf-stages"
                value={field.value ?? []}
                onChange={field.onChange}
                invalid={errors.stage_keys !== undefined}
              />
            )}
          />
        </FormField>

        <div className="grid grid-cols-2 gap-2">
          <FormField
            id="pf-poc-start"
            label="POC start"
            error={errors.poc_start?.message}
          >
            <Input
              id="pf-poc-start"
              type="date"
              {...register("poc_start", {
                setValueAs: (v: string | null) => (v ? v : null),
              })}
            />
          </FormField>
          <FormField
            id="pf-poc-end"
            label="POC end"
            error={errors.poc_end?.message}
          >
            <Input
              id="pf-poc-end"
              type="date"
              {...register("poc_end", {
                setValueAs: (v: string | null) => (v ? v : null),
              })}
            />
          </FormField>
        </div>

        <FormField
          id="pf-poc-result"
          label="Status POC"
          error={errors.poc_result?.message}
        >
          <Controller
            control={control}
            name="poc_result"
            render={({ field }) => (
              <Select
                value={field.value ?? NONE}
                onValueChange={(next) =>
                  field.onChange(next === NONE ? null : (next as PocResult))
                }
              >
                <SelectTrigger id="pf-poc-result" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Belum ada hasil</SelectItem>
                  {POC_RESULTS.map((result) => (
                    <SelectItem key={result} value={result}>
                      {POC_RESULT_LABELS[result]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>

        <FormField
          id="pf-notes"
          label="Notes"
          error={errors.notes?.message}
          className="sm:col-span-2"
        >
          <Textarea
            id="pf-notes"
            rows={3}
            maxLength={NOTES_MAX}
            {...register("notes")}
          />
        </FormField>
      </form>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          type="submit"
          form="project-form"
          disabled={mutation.isPending || ownerHasNoProducts}
        >
          {mutation.isPending ? "Menyimpan..." : "Simpan"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}
