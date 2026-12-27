import { zodResolver } from "@hookform/resolvers/zod";
import type { BantKey } from "@shared/bant";
import {
  DEAL_REG_MAX,
  DEAL_TYPE_LABELS,
  DEAL_TYPES,
  type DealType,
  DISTRIBUTOR_MAX,
  DISTRIBUTOR_SUGGESTIONS,
} from "@shared/deal-fields";
import {
  FUNNEL_STATUS_LABELS,
  FUNNEL_STATUSES,
  type FunnelStatus,
} from "@shared/funnel-status";
import {
  LINK_REQUIRED,
  NOTES_MAX,
  POC_RESULT_LABELS,
  POC_RESULTS,
  type PocResult,
  PROJECT_NAME_MAX,
  PROJECT_PRODUCT_MESSAGE,
  projectCreateSchema,
} from "@shared/schemas/project";
import type {
  MeResponse,
  ProjectDetailView,
  ProjectView,
  RenewalDraft,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { FormDialog } from "@/components/form-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useDealProducts } from "@/hooks/use-deal-products";
import { api } from "@/lib/api";
import { ApiError, errorMessage, toastApiError, unwrap } from "@/lib/api-error";
import {
  divisionsQueryOptions,
  personnelQueryOptions,
} from "@/lib/master-data";
import { canAssignTo } from "@/lib/me";
import {
  linkCandidatesQueryOptions,
  projectDetailQueryOptions,
} from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import { useTenantField } from "@/lib/tenant-create";
import { BantToggleGroup } from "./bant-toggle-group";
import type { EntityOption } from "./entity-combobox";
import { applyServerError, FormField } from "./form-field";
import { CustomerCombobox, SalesCombobox } from "./master-comboboxes";
import { MoneyInput } from "./money-input";
import { ProductMultiPicker } from "./product-picker";
import { type LinkChoice, ProjectLinkChoice } from "./project-link-choice";
import { QueryError } from "./query-error";
import { StageMultiSelect } from "./stage-multi-select";
import { TenantField } from "./tenant-field";

type FormInput = z.input<typeof projectCreateSchema>;
type FormOutput = z.output<typeof projectCreateSchema>;

const NONE = "__none__";
/** Pilihan status "Ikuti stage" (project baru): status diturunkan dari stage. */
const FOLLOW_STAGES = "__follow__";

const FIELDS = [
  "customer_id",
  "project_name",
  "owner_id",
  "product_ids",
  "sales_person_id",
  "sales_division_id",
  "deal_value",
  "deal_currency",
  "bant_budget",
  "bant_authority",
  "bant_need",
  "bant_timeline",
  "poc_start",
  "poc_end",
  "poc_result",
  "stage_keys",
  "funnel_status",
  "deal_type",
  "target_close_month",
  "distributor",
  "deal_reg",
  "license_end",
  "notes",
] as const;

function defaultsFor(
  project: ProjectDetailView | null,
  ownerId: string,
  renewal: RenewalDraft | null,
): FormInput {
  if (renewal) {
    return {
      ...defaultsFor(null, renewal.owner.id, null),
      customer_id: renewal.customer.id,
      product_ids: renewal.products.map((product) => product.id),
      sales_person_id: renewal.sales_person?.id ?? "",
      sales_division_id: renewal.sales_division?.id ?? null,
      deal_value: renewal.deal_value,
      deal_currency: renewal.deal_currency,
      deal_type: renewal.deal_type,
      target_close_month: renewal.target_close_month,
      distributor: renewal.distributor ?? "",
    };
  }
  return {
    customer_id: project?.customer.id ?? "",
    project_name: project?.project_name ?? "",
    owner_id: project?.owner.id ?? ownerId,
    product_ids: project?.product_ids ?? [],
    // Sales wajib. Project lama tanpa sales harus memilih sales saat diedit.
    sales_person_id: project?.sales_person?.id ?? "",
    sales_division_id: project?.sales_division?.id ?? null,
    deal_value: project?.deal_value ?? 0,
    deal_currency: project?.deal_currency ?? "IDR",
    bant_budget: project?.bant_budget === 25 ? 25 : 0,
    bant_authority: project?.bant_authority === 25 ? 25 : 0,
    bant_need: project?.bant_need === 25 ? 25 : 0,
    bant_timeline: project?.bant_timeline === 25 ? 25 : 0,
    poc_start: project?.poc_start ?? null,
    poc_end: project?.poc_end ?? null,
    poc_result: project?.poc_result ?? null,
    stage_keys: project?.stages.map((stage) => stage.stage) ?? [],
    // Project baru: kosong = status diturunkan dari stage oleh server.
    funnel_status: project?.funnel_status,
    deal_type: project?.deal_type ?? null,
    target_close_month: project?.target_close_month ?? null,
    distributor: project?.distributor ?? "",
    deal_reg: project?.deal_reg ?? "",
    license_end: project?.license_end ?? null,
    notes: project?.notes ?? "",
  };
}

/**
 * Form tambah dan edit project (react-hook-form + schema zod bersama).
 * Field pemilik hanya tampil untuk manager dan admin. Pilihan produk berisi
 * semua produk aktif tim deal, ditambah produk lama project saat edit.
 */
export function ProjectFormDialog({
  open,
  onOpenChange,
  project,
  renewal = null,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` untuk project baru. */
  project: ProjectView | null;
  /** Isian awal project baru yang melanjutkan deal Close Won. */
  renewal?: RenewalDraft | null;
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
      renewal={project ? null : renewal}
      me={me}
    />
  );
}

function ProjectFormContent({
  open,
  onOpenChange,
  project,
  renewal,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetailView | null;
  renewal: RenewalDraft | null;
  me: MeResponse;
}) {
  const queryClient = useQueryClient();
  const canPickOwner = me.permissions.manageTeamRecords;
  const selfId = me.actor.personnelId;
  // Field_Tenant hanya di form tambah. Opsi pemilik dan produk dimuat untuk
  // Tenant yang dipilih di field itu.
  const tenantField = useTenantField(me, "deals");
  const createTenantId = project
    ? undefined
    : (renewal?.tenant.id ?? tenantField.tenantId ?? undefined);
  const { data: personnel = [] } = useQuery({
    ...personnelQueryOptions(false, createTenantId),
    enabled: open,
  });
  const { data: divisions = [] } = useQuery({
    ...divisionsQueryOptions,
    enabled: open,
  });
  const staffOptions = personnel.filter(
    (p) => p.role === "staff" && canAssignTo(me, p.id),
  );
  const defaultOwner = project?.owner.id ?? (canPickOwner ? "" : selfId);

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(projectCreateSchema),
    defaultValues: defaultsFor(project, defaultOwner, renewal),
  });
  const { control, handleSubmit, reset, setError, setValue, register } = form;
  const errors = form.formState.errors;
  const formRef = useRef<HTMLFormElement>(null);
  const [customer, setCustomer] = useState<EntityOption | null>(null);
  const [sales, setSales] = useState<EntityOption | null>(null);

  useEffect(() => {
    if (!open) return;
    reset(defaultsFor(project, defaultOwner, renewal));
    const source = project ?? renewal;
    setCustomer(
      source ? { id: source.customer.id, label: source.customer.name } : null,
    );
    setSales(
      source?.sales_person
        ? {
            id: source.sales_person.id,
            label: source.sales_person.name,
            hint: source.sales_division?.code,
          }
        : null,
    );
  }, [open, project, renewal, defaultOwner, reset]);

  const ownerId = useWatch({ control, name: "owner_id" }) ?? "";
  const customerId = useWatch({ control, name: "customer_id" }) ?? "";
  const productIds = useWatch({ control, name: "product_ids" }) ?? [];

  // Deal yang sama di divisi lain (hanya saat menambah project).
  const candidatesQuery = useQuery({
    ...linkCandidatesQueryOptions({
      tenantId: createTenantId,
      customerId,
      productIds,
    }),
    // Tim tujuan harus sudah dipilih: kandidat bergantung pada divisi tim itu.
    enabled:
      open &&
      !project &&
      (!tenantField.visible || createTenantId !== undefined) &&
      customerId !== "" &&
      productIds.length > 0,
  });
  const candidates = project ? [] : (candidatesQuery.data ?? []);
  // Selama kandidat dicek atau gagal dicek, simpan ditahan: tanpa daftar
  // kandidat, pengguna tidak tahu apakah deal akan digabung.
  const checkingCandidates =
    !project && candidatesQuery.fetchStatus === "fetching";
  const candidatesFailed = !project && candidatesQuery.isError;
  const [linkChoice, setLinkChoice] = useState<LinkChoice | null>(null);
  const [linkError, setLinkError] = useState<string | undefined>();
  // Pemilih customer, produk, dan sales tidak memakai input native.
  // Pastikan pesan validasi terlihat walau pengguna sedang di akhir form.
  const submitCount = form.formState.submitCount;
  const errorFields = Object.keys(errors).join(",");
  useEffect(() => {
    if (!linkError && (!submitCount || !errorFields)) return;
    const root = formRef.current;
    if (!root) return;
    for (const section of root.querySelectorAll("details")) {
      if (section.querySelector('[role="alert"]')) section.open = true;
    }
    const field = root.querySelector('[role="alert"]')?.parentElement;
    field?.scrollIntoView({ block: "nearest" });
  }, [submitCount, linkError, errorFields]);
  const candidateKey = candidates.map((c) => c.id).join(",");
  // Pilihan disesuaikan saat kandidat berubah: satu kandidat = gabung secara
  // default, lebih dari satu = pengguna wajib memilih.
  useEffect(() => {
    const ids = candidateKey === "" ? [] : candidateKey.split(",");
    if (ids.length === 0) setLinkError(undefined);
    setLinkChoice((current) => {
      if (ids.length === 0) return null;
      if (current === "new" || (current !== null && ids.includes(current))) {
        return current;
      }
      return ids.length === 1 ? (ids[0] ?? null) : null;
    });
  }, [candidateKey]);
  const currency = useWatch({ control, name: "deal_currency" }) ?? "IDR";
  const bant = useWatch({
    control,
    name: ["bant_budget", "bant_authority", "bant_need", "bant_timeline"],
  });

  const dealProducts = useDealProducts(
    project?.tenant.id ?? createTenantId,
    personnel.find((p) => p.id === ownerId),
  );
  // Produk lama project yang sudah nonaktif: boleh dipertahankan, tidak bisa
  // dipilih ulang setelah dilepas.
  const teamIds = new Set(dealProducts.team.map((p) => p.id));
  const legacy = (project?.products ?? []).filter(
    (p) => !teamIds.has(p.id) && productIds.includes(p.id),
  );
  const productGroups = [
    { heading: "Produk di project ini", products: legacy },
    { heading: "Produk saya", products: dealProducts.mine },
    { heading: "Produk lain di tim", products: dealProducts.others },
  ];

  const mutation = useMutation({
    mutationFn: async (values: FormOutput) => {
      const { link: _link, ...fields } = values;
      // Status hanya dikirim bila diubah di form; selain itu mengikuti stage.
      const statusTouched = form.formState.dirtyFields.funnel_status === true;
      const body = {
        ...fields,
        owner_id: canPickOwner ? fields.owner_id : undefined,
        funnel_status: statusTouched ? fields.funnel_status : undefined,
      };
      if (project) {
        const saved = await unwrap(
          api.api.projects[":id"].$patch({
            param: { id: project.id },
            json: body,
          }),
        );
        return { ...saved, joined: false };
      }
      return unwrap(
        api.api.projects.$post({
          json: {
            ...body,
            tenant_id: createTenantId,
            renewal_of: renewal?.renewal_of,
            link: linkChoice ?? "auto",
          },
        }),
      );
    },
    onSuccess: async (saved) => {
      const origin = saved.divisions.find((division) => division.is_origin);
      toast.success(
        saved.joined
          ? `Tim Anda bergabung ke deal ${saved.customer.name}${origin ? ` milik ${origin.tenant.name}` : ""}.`
          : project
            ? `Project ${saved.customer.name} diperbarui.`
            : `Project ${saved.customer.name} dibuat.`,
      );
      // Produk yang belum dipegang pemilik ditambahkan server.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all }),
      ]);
      onOpenChange(false);
    },
    onError: (error) => {
      // Kandidat pasangan berubah sejak form dibuka: muat ulang pilihannya.
      if (error instanceof ApiError && error.fields?.link !== undefined) {
        void candidatesQuery.refetch();
        setLinkError(
          error.fields.link === LINK_REQUIRED
            ? "Pilih deal yang mau digabung, atau buat deal terpisah."
            : error.fields.link,
        );
        toastApiError(error);
        return;
      }
      // Konflik stage (409) menjelaskan alasannya di toast, bukan di field.
      if (error instanceof ApiError && error.status === 409) {
        toastApiError(error);
        return;
      }
      applyServerError(error, setError, FIELDS);
    },
  });

  const joining =
    !project &&
    linkChoice !== null &&
    linkChoice !== "new" &&
    candidates.some((candidate) => candidate.id === linkChoice);

  const submit = handleSubmit((values) => {
    if (checkingCandidates || candidatesFailed) return;
    if (!project && candidates.length > 1 && linkChoice === null) {
      setLinkError("Pilih deal yang mau digabung, atau buat deal terpisah.");
      return;
    }
    // Sales hanya wajib bila project baru benar-benar dibuat.
    if (!joining && !values.sales_person_id) {
      setError("sales_person_id", { message: "Sales wajib dipilih." });
      return;
    }
    mutation.mutate(values);
  });

  const teamHasNoProducts =
    dealProducts.query.isSuccess &&
    dealProducts.team.length === 0 &&
    legacy.length === 0;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
      className="max-h-[92svh] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 overflow-hidden p-0 sm:max-w-2xl sm:p-0"
    >
      <DialogHeader className="px-5 pt-5 pr-12 text-left sm:px-6">
        <DialogTitle>
          {project
            ? "Edit project"
            : renewal
              ? `Renewal ${renewal.customer.name}`
              : "Tambah project"}
        </DialogTitle>
        <DialogDescription className={renewal ? undefined : "sr-only"}>
          {renewal
            ? `Isian awal diambil dari deal sebelumnya. Deal ini akan masuk ke ${renewal.tenant.name}.`
            : "Customer dan sales bisa dicari atau ditambahkan langsung."}
        </DialogDescription>
      </DialogHeader>
      <form
        ref={formRef}
        id="project-form"
        className="grid min-h-0 gap-3 overflow-y-auto overscroll-contain px-5 py-1 sm:grid-cols-2 sm:gap-4 sm:px-6 [&>*]:min-w-0"
        onSubmit={submit}
      >
        {canPickOwner || (!project && !renewal && tenantField.visible) ? (
          <h3 className="font-semibold sm:col-span-2">Penanggung jawab</h3>
        ) : null}
        {!project && !renewal && tenantField.visible ? (
          <TenantField
            id="pf-tenant"
            value={tenantField.tenantId}
            options={tenantField.options}
            className={canPickOwner ? undefined : "sm:col-span-2"}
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
            label="Pemilik"
            error={
              errors.owner_id && !ownerId
                ? "Pilih pemilik project."
                : errors.owner_id?.message
            }
            className={
              !project && !renewal && tenantField.visible
                ? undefined
                : "sm:col-span-2"
            }
          >
            <Controller
              control={control}
              name="owner_id"
              render={({ field }) => (
                <Select
                  value={field.value ?? ""}
                  onValueChange={(next) => {
                    field.onChange(next);
                    // Produk baru wajib dipegang pemilik baru.
                    if (!project) setValue("product_ids", []);
                  }}
                >
                  <SelectTrigger
                    id="pf-owner"
                    aria-invalid={!!errors.owner_id}
                    className="w-full"
                  >
                    <SelectValue placeholder="Pilih pemilik" />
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

        <h3 className="font-semibold first:mt-0 sm:col-span-2 mt-2">
          {renewal ? "Produk renewal" : "Customer dan produk"}
        </h3>
        {renewal ? null : (
          <FormField
            id="pf-customer"
            label="Customer"
            error={errors.customer_id?.message}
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
        )}

        <FormField
          label="Produk"
          error={ownerId ? errors.product_ids?.message : undefined}
          id="pf-products"
          className={renewal ? "sm:col-span-2" : undefined}
        >
          {ownerId === "" ? (
            <Button
              id="pf-products"
              type="button"
              variant="outline"
              className="justify-start rounded-lg border-input font-normal"
              disabled
            >
              Pilih pemilik dulu
            </Button>
          ) : dealProducts.query.isPending ? (
            <Skeleton className="h-40" />
          ) : dealProducts.query.isError ? (
            <QueryError
              error={dealProducts.query.error}
              onRetry={() => void dealProducts.query.refetch()}
            />
          ) : teamHasNoProducts ? (
            <Alert>
              <AlertDescription>
                {PROJECT_PRODUCT_MESSAGE} Tim ini belum punya produk aktif.{" "}
                {me.permissions.manageProducts ? (
                  <Link
                    to="/settings"
                    search={{ tab: "products" }}
                    className="underline"
                  >
                    Tambah produk di Pengaturan
                  </Link>
                ) : (
                  "Minta manager menambahkan produk tim."
                )}
              </AlertDescription>
            </Alert>
          ) : (
            <Controller
              control={control}
              name="product_ids"
              render={({ field }) => (
                <ProductMultiPicker
                  groups={productGroups}
                  value={field.value ?? []}
                  onChange={field.onChange}
                />
              )}
            />
          )}
        </FormField>

        <ProjectLinkChoice
          candidates={candidates}
          value={linkChoice}
          onChange={(next) => {
            setLinkChoice(next);
            setLinkError(undefined);
          }}
          error={linkError}
        />
        {!joining && (
          <FormField
            id="pf-project-name"
            label="Nama project (opsional)"
            error={errors.project_name?.message}
            className="sm:col-span-2"
          >
            <Input
              id="pf-project-name"
              maxLength={PROJECT_NAME_MAX}
              {...register("project_name")}
            />
          </FormField>
        )}
        {candidatesFailed ? (
          <Alert variant="destructive" className="sm:col-span-2">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              Deal yang sama di divisi lain belum bisa dicek, jadi project belum
              bisa disimpan.
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void candidatesQuery.refetch()}
              >
                Coba lagi
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        <h3 className="mt-2 font-semibold sm:col-span-2">Nilai dan target</h3>

        <FormField
          id="pf-deal"
          label="Nilai deal"
          error={errors.deal_value?.message ?? errors.deal_currency?.message}
        >
          <div className="flex gap-2">
            <Controller
              control={control}
              name="deal_currency"
              render={({ field }) => (
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={field.value ?? "IDR"}
                  onValueChange={(next) => {
                    // Klik ulang item aktif mengirim "", jadi diabaikan.
                    if (next === "IDR" || next === "USD") field.onChange(next);
                  }}
                  aria-label="Mata uang deal"
                  className="h-10"
                >
                  <ToggleGroupItem value="IDR">Rp</ToggleGroupItem>
                  <ToggleGroupItem value="USD">US$</ToggleGroupItem>
                </ToggleGroup>
              )}
            />
            <div className="min-w-0 flex-1">
              <Controller
                control={control}
                name="deal_value"
                render={({ field }) => (
                  <MoneyInput
                    id="pf-deal"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    currency={currency}
                    invalid={errors.deal_value !== undefined}
                  />
                )}
              />
            </div>
          </div>
        </FormField>

        <FormField
          id="pf-target-close"
          label="Target close"
          error={errors.target_close_month?.message}
        >
          <Input
            id="pf-target-close"
            type="month"
            {...register("target_close_month", {
              setValueAs: (v: string | null) => (v ? v : null),
            })}
          />
        </FormField>

        <h3 className="mt-2 font-semibold sm:col-span-2">Sales dan status</h3>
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
          id="pf-stages"
          label="Stage"
          error={errors.stage_keys?.message}
          hint={
            project
              ? "Stage yang dihapus tetap tercatat di Riwayat perubahan."
              : undefined
          }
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

        <FormField
          id="pf-status"
          label="Status funnel"
          error={errors.funnel_status?.message}
          hint={
            project ? "Perubahan status berlaku untuk TPS dan PS." : undefined
          }
        >
          <Controller
            control={control}
            name="funnel_status"
            render={({ field }) => (
              <Select
                value={field.value ?? FOLLOW_STAGES}
                onValueChange={(next) =>
                  field.onChange(
                    next === FOLLOW_STAGES ? undefined : (next as FunnelStatus),
                  )
                }
              >
                <SelectTrigger id="pf-status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {project ? null : (
                    <SelectItem value={FOLLOW_STAGES}>Ikuti stage</SelectItem>
                  )}
                  {FUNNEL_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {FUNNEL_STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>

        <FormField
          id="pf-deal-type"
          label="Jenis deal"
          error={errors.deal_type?.message}
        >
          <Controller
            control={control}
            name="deal_type"
            render={({ field }) => (
              <Select
                value={field.value ?? NONE}
                onValueChange={(next) =>
                  field.onChange(next === NONE ? null : (next as DealType))
                }
              >
                <SelectTrigger id="pf-deal-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Belum diisi</SelectItem>
                  {DEAL_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {DEAL_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>

        <Disclosure
          label="BANT dan POC"
          className="sm:col-span-2"
          open={Boolean(
            errors.bant_budget ||
              errors.bant_authority ||
              errors.bant_need ||
              errors.bant_timeline ||
              errors.poc_start ||
              errors.poc_end ||
              errors.poc_result ||
              project?.poc_start ||
              project?.poc_result,
          )}
        >
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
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
              {errors.bant_budget ||
              errors.bant_authority ||
              errors.bant_need ||
              errors.bant_timeline ? (
                <p role="alert" className="text-destructive text-xs">
                  {errors.bant_budget?.message ??
                    errors.bant_authority?.message ??
                    errors.bant_need?.message ??
                    errors.bant_timeline?.message}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
              <FormField
                id="pf-poc-start"
                label="Mulai POC"
                error={errors.poc_start?.message}
              >
                <Controller
                  control={control}
                  name="poc_start"
                  render={({ field }) => (
                    <DateInput
                      id="pf-poc-start"
                      value={field.value ?? ""}
                      onValueChange={(value) => field.onChange(value || null)}
                      onBlur={field.onBlur}
                      ref={field.ref}
                    />
                  )}
                />
              </FormField>
              <FormField
                id="pf-poc-end"
                label="Selesai POC"
                error={errors.poc_end?.message}
              >
                <Controller
                  control={control}
                  name="poc_end"
                  render={({ field }) => (
                    <DateInput
                      id="pf-poc-end"
                      value={field.value ?? ""}
                      onValueChange={(value) => field.onChange(value || null)}
                      onBlur={field.onBlur}
                      ref={field.ref}
                    />
                  )}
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
          </div>
        </Disclosure>
        <Disclosure
          label="Distributor, registrasi, dan lisensi"
          className="sm:col-span-2"
          open={Boolean(
            errors.distributor ||
              errors.deal_reg ||
              errors.license_end ||
              project?.distributor ||
              project?.deal_reg ||
              project?.license_end ||
              renewal,
          )}
        >
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <FormField
              id="pf-distributor"
              label="Distributor"
              error={errors.distributor?.message}
            >
              <Input
                id="pf-distributor"
                list="pf-distributor-options"
                maxLength={DISTRIBUTOR_MAX}
                autoComplete="off"
                {...register("distributor")}
              />
              <datalist id="pf-distributor-options">
                {DISTRIBUTOR_SUGGESTIONS.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </FormField>

            <FormField
              id="pf-deal-reg"
              label="Registrasi deal"
              error={errors.deal_reg?.message}
            >
              <Input
                id="pf-deal-reg"
                maxLength={DEAL_REG_MAX}
                autoComplete="off"
                {...register("deal_reg")}
              />
            </FormField>

            <FormField
              id="pf-license-end"
              label="Lisensi berakhir"
              error={errors.license_end?.message}
            >
              <Controller
                control={control}
                name="license_end"
                render={({ field }) => (
                  <DateInput
                    id="pf-license-end"
                    value={field.value ?? ""}
                    onValueChange={(value) => field.onChange(value || null)}
                    onBlur={field.onBlur}
                    ref={field.ref}
                  />
                )}
              />
            </FormField>
          </div>
        </Disclosure>
        <FormField
          id="pf-notes"
          label="Catatan"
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
      <DialogFooter className="flex-row justify-end px-5 pb-5 sm:px-6">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          type="submit"
          form="project-form"
          disabled={
            mutation.isPending ||
            teamHasNoProducts ||
            checkingCandidates ||
            candidatesFailed
          }
        >
          {mutation.isPending
            ? "Menyimpan..."
            : checkingCandidates
              ? "Mengecek deal yang sama..."
              : joining
                ? "Gabung ke deal"
                : project
                  ? "Simpan perubahan"
                  : renewal
                    ? "Buat renewal"
                    : "Simpan project"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}
