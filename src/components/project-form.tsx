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
import { SaveLabel } from "@/components/save-label";
import { TargetClose } from "@/components/target-close";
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
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useDealProducts } from "@/hooks/use-deal-products";
import { useFunnelRenewals } from "@/hooks/use-funnel-renewals";
import { api } from "@/lib/api";
import { ApiError, errorMessage, unwrap } from "@/lib/api-error";
import { divisionsQueryOptions } from "@/lib/master-data";
import { canAssignTo } from "@/lib/me";
import {
  PIC_LABELS,
  PROJECT_LABELS,
  SALES_PIC_LABEL,
} from "@/lib/project-labels";
import {
  linkCandidatesQueryOptions,
  projectDetailQueryOptions,
  saveProjectChanges,
} from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import { funnelText } from "@/lib/status-colors";
import { BantToggleGroup } from "./bant-toggle-group";
import type { EntityOption } from "./entity-combobox";
import { applyServerError, FormField } from "./form-field";
import { CustomerCombobox, SalesCombobox } from "./master-comboboxes";
import { MoneyInput } from "./money-input";
import { ProductMultiPicker } from "./product-picker";
import { type LinkChoice, ProjectLinkChoice } from "./project-link-choice";
import { PartnerPicker, useProjectPartner } from "./project-partner";
import type { QuickProjectDraft } from "./project-quick-add-row";
import { QueryError } from "./query-error";
import { RenewalFields, WonServices } from "./renewals/project-services";
import { StageMultiSelect } from "./stage-multi-select";

type FormInput = z.input<typeof projectCreateSchema>;
type FormOutput = z.output<typeof projectCreateSchema>;

const validateProject = zodResolver(projectCreateSchema);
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
  quickDraft,
  onSaved,
  project,
  renewal = null,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` untuk project baru. */
  project: ProjectView | null;
  quickDraft?: QuickProjectDraft;
  onSaved?: () => void;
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
      key={open && project ? project.id : "new"}
      quickDraft={quickDraft}
      onSaved={onSaved}
      open={open}
      onOpenChange={onOpenChange}
      project={open && project ? (detail.data ?? null) : null}
      renewal={project ? null : renewal}
      me={me}
    />
  );
}

function ProjectFormContent({
  open,
  onOpenChange,
  quickDraft,
  onSaved,
  project: initialProject,
  renewal,
  me,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectDetailView | null;
  quickDraft?: QuickProjectDraft;
  onSaved?: () => void;
  renewal: RenewalDraft | null;
  me: MeResponse;
}) {
  // Pertahankan draf dan versi awal meski detail dimuat ulang saat tab aktif.
  const [project] = useState(initialProject);
  const queryClient = useQueryClient();
  const origin = project?.divisions.find((d) => d.is_origin);
  const canPickOwner =
    me.permissions.manageTeamRecords &&
    (!project ||
      (canAssignTo(me, project.owner.id) &&
        me.tenants.selected.includes(project.tenant.id)));
  const selfId = me.actor.personnelId;
  const { data: divisions = [] } = useQuery({
    ...divisionsQueryOptions,
    enabled: open,
  });
  const defaultOwner =
    project?.owner.id ??
    (canPickOwner && me.actor.role !== "staff" ? "" : selfId);

  const form = useForm<FormInput, unknown, FormOutput>({
    // Saat bergabung hanya identitas deal yang dipakai. Isian detail tetap
    // tersimpan di form jika pengguna kembali memilih project baru.
    resolver: (values, context, options) =>
      validateProject(
        joining
          ? {
              customer_id: values.customer_id,
              product_ids: values.product_ids,
              owner_id: values.owner_id,
            }
          : values,
        context,
        options,
      ),
    defaultValues: defaultsFor(project, defaultOwner, renewal),
  });
  const { control, handleSubmit, reset, setError, setValue, register } = form;
  const errors = form.formState.errors;
  const formRef = useRef<HTMLFormElement>(null);
  const committed = useRef(false);
  const [customer, setCustomer] = useState<EntityOption | null>(null);
  const [sales, setSales] = useState<EntityOption | null>(null);

  useEffect(() => {
    if (!open) return;
    committed.current = false;
    const defaults = defaultsFor(project, defaultOwner, renewal);
    if (quickDraft) {
      reset({
        ...defaults,
        customer_id: quickDraft.customer.id,
        owner_id: quickDraft.ownerId,
        product_ids: [quickDraft.productId],
        sales_person_id: quickDraft.sales?.id ?? "",
        sales_division_id: quickDraft.sales?.divisionId ?? null,
        deal_value: quickDraft.money.amount,
        deal_currency: quickDraft.money.currency,
      });
      setCustomer(quickDraft.customer);
      setSales(quickDraft.sales);
      return;
    }
    reset(defaults);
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
  }, [open, project, renewal, quickDraft, defaultOwner, reset]);

  const ownerId = useWatch({ control, name: "owner_id" }) ?? "";
  const customerId = useWatch({ control, name: "customer_id" }) ?? "";

  const selection = useWatch({ control, name: "product_ids" }) ?? [];
  const dealProducts = useDealProducts(
    me,
    ownerId,
    selection,
    project?.tenant.id ?? renewal?.tenant.id,
    open,
    quickDraft,
  );
  const {
    personnelQuery,
    staff: staffOptions,
    productIds,
    added: addedProducts,
    tenantId: team,
  } = dealProducts;
  const createTenantId = project ? undefined : team;
  const canCheck =
    open &&
    !project &&
    !!createTenantId &&
    !!ownerId &&
    !!customerId &&
    productIds.length > 0;

  // Deal yang sama di divisi lain (hanya saat menambah project).
  const candidatesQuery = useQuery({
    ...linkCandidatesQueryOptions({
      ownerId,
      tenantId: createTenantId,
      customerId,
      productIds,
    }),
    enabled: canCheck,
  });
  const candidates = canCheck ? (candidatesQuery.data ?? []) : [];
  // Selama kandidat dicek atau gagal dicek, simpan ditahan: tanpa daftar
  // kandidat, pengguna tidak tahu apakah deal akan digabung.
  const checkingCandidates =
    canCheck && (candidatesQuery.isPending || candidatesQuery.isFetching);
  const candidatesFailed = canCheck && candidatesQuery.isError;

  // Konfirmasi hanya berlaku untuk kombinasi yang benar-benar ditinjau.
  const linkScope = JSON.stringify([
    createTenantId,
    ownerId,
    customerId,
    [...productIds].sort(),
    candidates.map((candidate) => candidate.id).sort(),
  ]);
  const [decision, setDecision] = useState<{
    scope: string;
    choice: LinkChoice | null;
  } | null>(null);
  const linkChoice = decision?.scope === linkScope ? decision.choice : null;
  const [linkError, setLinkError] = useState<string | undefined>();

  useEffect(() => {
    if (!open || (decision && decision.scope !== linkScope)) {
      setDecision(null);
      setLinkError(undefined);
    }
  }, [decision, linkScope, open]);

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
  const targetClose = useWatch({ control, name: "target_close_month" });
  const currency = useWatch({ control, name: "deal_currency" }) ?? "IDR";
  const bant = useWatch({
    control,
    name: ["bant_budget", "bant_authority", "bant_need", "bant_timeline"],
  });

  // Produk lama project yang sudah nonaktif: boleh dipertahankan, tidak bisa
  // dipilih ulang setelah dilepas.
  const teamIds = new Set(dealProducts.team.map((p) => p.id));
  const legacy = (project?.products ?? []).filter(
    (p) => !teamIds.has(p.id) && productIds.includes(p.id),
  );
  const productGroups = [
    { heading: "Produk di Project Ini", products: legacy },
    {
      heading: canPickOwner ? "Produk PIC" : "Produk Saya",
      products: dealProducts.mine,
    },
    {
      heading:
        project || renewal
          ? ownerId
            ? "Produk Lain di Tim"
            : "Produk Tim"
          : "Produk Aktif",
      products: dealProducts.others,
    },
  ];
  const match = candidates.find((candidate) => candidate.id === linkChoice);
  const joining: boolean = !!match;
  const choosingDeal = candidates.length > 0 && !linkChoice;

  const technical =
    (origin?.division ??
      me.tenants.access.find((t) => t.id === team)?.division) === "tps";
  const assigned = project?.divisions.find((d) => !d.is_origin);
  const ownChoices = dealProducts.assignments.filter(
    (a) => a.ownerId === ownerId,
  );
  const resolveSelf =
    !canPickOwner &&
    !project &&
    !renewal &&
    !!selection.length &&
    ownChoices.length > 1;
  const ownerOptions = canPickOwner ? dealProducts.assignments : ownChoices;
  const ownerLabel = !team
    ? "PIC PS atau TPS"
    : technical
      ? PIC_LABELS.tps
      : PIC_LABELS.ps;
  const partnerLabel = !team
    ? "PIC Pasangan"
    : technical
      ? PIC_LABELS.ps
      : PIC_LABELS.tps;
  const needsPartner = !assigned && !joining && !choosingDeal;
  const partner = useProjectPartner(
    team,
    ownerId,
    productIds,
    open && needsPartner,
  );
  const [dealType, status, stages, license, amount] = useWatch({
    control,
    name: [
      "deal_type",
      "funnel_status",
      "stage_keys",
      "license_end",
      "deal_value",
    ],
  });
  const manual = status !== project?.funnel_status ? status : undefined;
  const won = manual ? manual === "won" : !!stages?.includes("close_won");
  const lost = manual
    ? manual === "lost" || manual === "dropped"
    : !!stages?.includes("close_lost") || status === "dropped";
  const ps =
    assigned?.division === "ps"
      ? { tenant_id: assigned.tenant.id, owner_id: assigned.owner.id }
      : partner.partner;
  const services = useFunnelRenewals({
    open: open && !joining && !choosingDeal,
    me,
    project,
    psTeam: technical ? ps?.tenant_id : team,
    psOwner: technical ? ps?.owner_id : ownerId,
    customerId,
    productIds,
    catalog: dealProducts.query.data ?? [],
    isRenewal: dealType === "renewal",
    legacy: !!renewal || !!project?.legacy_renewal,
    won,
    lost,
    value: amount ?? 0,
    license: license ?? "",
  });
  const dirty = form.formState.isDirty || services.dirty;
  const serviceError =
    errors.root?.services && services.error && services.errorField
      ? { id: services.errorField, message: services.error }
      : undefined;

  const mutation = useMutation({
    mutationFn: async (values: FormOutput) => {
      const { link: _link, ...fields } = values;
      // Status hanya dikirim bila diubah di form; selain itu mengikuti stage.
      const statusTouched = form.getFieldState("funnel_status").isDirty;
      const body = {
        ...fields,
        ...services.fields,
        product_ids: productIds,
        partner: needsPartner ? partner.partner : undefined,
        owner_id: canPickOwner ? fields.owner_id : undefined,
        funnel_status: statusTouched ? fields.funnel_status : undefined,
      };
      if (project) {
        const saved = await saveProjectChanges(queryClient, project, body);
        return { ...saved, joined: false };
      }
      return unwrap(
        api.api.projects.$post({
          json: {
            ...(joining
              ? {
                  customer_id: fields.customer_id,
                  product_ids: productIds,
                  owner_id: body.owner_id,
                }
              : body),
            tenant_id: createTenantId,
            renewal_of: renewal?.renewal_of,
            // Recheck if the other team created a match since the last lookup.
            link: linkChoice ?? "none",
          },
        }),
      );
    },
    onSuccess: async (saved) => {
      committed.current = true;
      toast.success(
        saved.joined
          ? `Tim Anda bergabung ke deal bersama ${saved.customer.name}.`
          : project
            ? `Project ${saved.customer.name} diperbarui.`
            : `Project ${saved.customer.name} dibuat.`,
      );
      // Produk yang belum dipegang pemilik ditambahkan server.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all }),
      ]);
      onSaved?.();
      onOpenChange(false);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fields?.partner) {
        void partner.retry();
        setError("root.server", { message: error.fields.partner });
        return;
      }
      // Kandidat pasangan berubah sejak form dibuka: muat ulang pilihannya.
      if (error instanceof ApiError && error.fields?.link !== undefined) {
        void candidatesQuery.refetch();
        setDecision({ scope: linkScope, choice: null });
        setLinkError(
          error.fields.link === LINK_REQUIRED
            ? "Pilih deal yang mau digabung, atau buat deal terpisah."
            : error.fields.link,
        );
        return;
      }
      applyServerError(error, setError, FIELDS, true);
    },
  });

  const submit = handleSubmit((values) => {
    if (pendingAction) return;
    if (services.error) {
      setError("root.services", { message: services.error });
      const field =
        services.errorField && document.getElementById(services.errorField);
      if (field) {
        const section = field.closest("details");
        if (section) section.open = true;
        field.focus();
      }
      return;
    }
    // Sales hanya wajib bila project baru benar-benar dibuat.
    if (!joining && !values.sales_person_id) {
      setError("sales_person_id", { message: "Pilih Sales PIC." });
      return;
    }
    mutation.mutate(values);
  });
  const teamHasNoProducts =
    dealProducts.query.isSuccess &&
    dealProducts.team.length === 0 &&
    legacy.length === 0;

  function nextAction() {
    if (mutation.isPending) return "Menyimpan…";
    if (renewal && !me.tenants.selected.includes(renewal.tenant.id))
      return "Pilih tim asal di Lingkup Data untuk membuat renewal.";
    if (!customerId) return "Pilih customer";
    if (teamHasNoProducts) return "Tim belum punya produk aktif";
    if (dealProducts.query.isError) return "Coba muat ulang produk";
    if (dealProducts.query.isPending) return "Memuat produk…";
    if (!selection.length) return "Pilih produk";
    if (dealProducts.incompatible) return "Periksa pilihan produk";
    if (!project && personnelQuery.isPending) return "Memuat PIC…";
    if ((!project || canPickOwner) && personnelQuery.isError)
      return "Coba muat ulang daftar PIC";
    if (canPickOwner && personnelQuery.isSuccess && !staffOptions.length)
      return "Tim belum punya PIC aktif";
    if (!ownerId || !dealProducts.ownerValid) return "Pilih PIC yang sesuai";
    if (!team) return "Pilih penugasan PIC";
    if (checkingCandidates) return "Mengecek deal…";
    if (services.checking) return "Mencari layanan yang sesuai…";
    if (candidatesFailed) return "Coba lagi pengecekan deal";
    if (choosingDeal) return "Tentukan deal yang sesuai";
    if (needsPartner && partner.failed) return "Coba muat ulang daftar PIC";
    if (needsPartner && !partner.partner) {
      if (partner.ready && !partner.options.length)
        return partner.loading
          ? "Mencari PIC…"
          : `${partnerLabel} belum tersedia`;
      return `Pilih ${partnerLabel}`;
    }
    if (!joining && !sales) return "Pilih Sales PIC";
    return null;
  }
  const pendingAction = nextAction();

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={() => !committed.current && dirty}
      pending={mutation.isPending}
      className="max-h-[92svh] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 overflow-hidden p-0 sm:max-w-2xl sm:p-0"
    >
      <DialogHeader className="px-4 pt-4 pr-14 text-left sm:pl-6 sm:pt-6">
        <DialogTitle>
          {project
            ? "Edit project"
            : renewal
              ? `Renewal ${renewal.customer.name}`
              : "Tambah project"}
        </DialogTitle>
        <DialogDescription>
          {renewal
            ? `Isian awal diambil dari deal sebelumnya. Deal ini akan masuk ke ${renewal.tenant.name}.`
            : "Kolom bertanda * wajib diisi."}
        </DialogDescription>
      </DialogHeader>
      <form
        ref={formRef}
        id="project-form"
        className="grid min-h-0 content-start gap-3 overflow-y-auto overscroll-contain px-4 py-1 sm:grid-cols-2 sm:gap-4 sm:px-6 [&>*]:min-w-0"
        onSubmit={submit}
        onInvalidCapture={(event) => {
          if (!(event.target instanceof HTMLElement)) return;
          const section = event.target.closest("details");
          if (section) section.open = true;
        }}
      >
        <h3 className="text-base font-semibold sm:col-span-2">
          Informasi Project
        </h3>
        {renewal ? null : (
          <FormField
            id="pf-customer"
            label="Customer"
            required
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
          required
          error={
            dealProducts.incompatible
              ? "Tidak ada tim yang menangani semua produk ini. Hapus salah satu produk atau buat project terpisah."
              : errors.product_ids?.message
          }
          id="pf-products"
          className={renewal ? "sm:col-span-2" : undefined}
        >
          {dealProducts.query.isPending ? (
            <Skeleton className="h-10" />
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
        {!joining && !choosingDeal && (
          <FormField
            id="pf-project-name"
            label={`${PROJECT_LABELS.project_name} (opsional)`}
            className="sm:col-span-2"
            error={errors.project_name?.message}
          >
            <Input
              id="pf-project-name"
              placeholder="Nama pembeda untuk project serupa"
              maxLength={PROJECT_NAME_MAX}
              {...register("project_name")}
            />
          </FormField>
        )}
        <h3 className="mt-2 text-base font-semibold sm:col-span-2">
          Penanggung Jawab
        </h3>
        {canPickOwner || resolveSelf ? (
          <FormField
            id="pf-owner"
            label={ownerLabel}
            required
            error={
              errors.owner_id && !ownerId
                ? "Pilih PIC."
                : errors.owner_id?.message
            }
            hint={
              !project &&
              ownerId &&
              personnelQuery.isSuccess &&
              addedProducts.length > 0
                ? `Saat disimpan, ${addedProducts.map((p) => p.name).join(", ")} akan ditambahkan ke produk PIC ini.`
                : undefined
            }
          >
            {personnelQuery.isError ? (
              <QueryError
                error={personnelQuery.error}
                onRetry={() => void personnelQuery.refetch()}
              />
            ) : personnelQuery.isPending ? (
              <Skeleton className="h-10" />
            ) : !staffOptions.length ? (
              <p role="status" className="text-muted-foreground text-sm">
                Belum ada staf yang bisa dipilih di tim ini.
              </p>
            ) : (
              <Controller
                control={control}
                name="owner_id"
                render={({ field }) => (
                  <Select
                    value={
                      project || renewal
                        ? dealProducts.ownerValid
                          ? (field.value ?? "")
                          : ""
                        : team && dealProducts.ownerValid
                          ? JSON.stringify([field.value, team])
                          : ""
                    }
                    onValueChange={(value) => {
                      if (project || renewal) {
                        field.onChange(value);
                      } else {
                        const [nextOwner, nextTeam] = JSON.parse(value) as [
                          string,
                          string,
                        ];
                        field.onChange(nextOwner);
                        dealProducts.chooseTeam(nextTeam, nextOwner);
                      }
                    }}
                  >
                    <SelectTrigger
                      id="pf-owner"
                      aria-required="true"
                      aria-invalid={!!errors.owner_id}
                      className="w-full"
                    >
                      <SelectValue
                        placeholder={
                          resolveSelf ? "Pilih penugasan PIC" : "Pilih PIC"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {project || renewal
                        ? staffOptions.map((person) => (
                            <SelectItem key={person.id} value={person.id}>
                              {person.caption}
                            </SelectItem>
                          ))
                        : (["ps", "tps"] as const).map((division) => {
                            const group = ownerOptions.filter(
                              (option) => option.division === division,
                            );
                            if (!group.length) return null;
                            return (
                              <SelectGroup key={division}>
                                <SelectLabel>
                                  {PIC_LABELS[division]}
                                </SelectLabel>
                                {group.map((assignment) => {
                                  const value = JSON.stringify([
                                    assignment.ownerId,
                                    assignment.teamId,
                                  ]);
                                  return (
                                    <SelectItem key={value} value={value}>
                                      {assignment.caption}
                                    </SelectItem>
                                  );
                                })}
                              </SelectGroup>
                            );
                          })}
                    </SelectContent>
                  </Select>
                )}
              />
            )}
          </FormField>
        ) : (
          <div className="flex flex-col gap-1.5 text-sm">
            <p className="font-semibold leading-snug">{ownerLabel}</p>
            {personnelQuery.isError && !project && (
              <QueryError
                error={personnelQuery.error}
                onRetry={() => void personnelQuery.refetch()}
              />
            )}
            {!dealProducts.ownerValid &&
              personnelQuery.isSuccess &&
              selection.length > 0 && (
                <p role="alert">Pilih produk dari tim Anda.</p>
              )}
            <p className="flex min-h-10 items-center [overflow-wrap:anywhere]">
              {origin?.owner.full_name ??
                renewal?.owner.full_name ??
                me.actor.fullName}
            </p>
            {!project &&
              personnelQuery.isSuccess &&
              addedProducts.length > 0 && (
                <p className="text-muted-foreground text-xs">
                  {addedProducts.map((p) => p.name).join(", ")} akan ditambahkan
                  ke produk Anda.
                </p>
              )}
          </div>
        )}
        {needsPartner && team ? (
          <PartnerPicker state={partner} label={partnerLabel} />
        ) : !needsPartner ? (
          <div className="flex flex-col gap-1.5 text-sm">
            <p className="font-semibold leading-snug">{partnerLabel}</p>
            <p className="flex min-h-10 items-center [overflow-wrap:anywhere]">
              {assigned?.owner.full_name ??
                match?.owner_short_name ??
                "Pilih deal di bawah"}
            </p>
          </div>
        ) : null}
        <ProjectLinkChoice
          candidates={candidates}
          value={linkChoice}
          onChange={(next) => {
            setDecision({ scope: linkScope, choice: next });
            setLinkError(undefined);
          }}
          error={linkError}
        />
        {linkError && !candidates.length && !candidatesFailed && (
          <p role="alert" className="text-destructive text-xs sm:col-span-2">
            {linkError}
          </p>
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
        {!joining && !choosingDeal && (
          <>
            <FormField
              id="pf-sales"
              label={SALES_PIC_LABEL}
              required
              error={errors.sales_person_id?.message}
            >
              <SalesCombobox
                id="pf-sales"
                value={sales}
                invalid={!!errors.sales_person_id}
                onChange={(option) => {
                  setSales(option);
                  setValue("sales_person_id", option?.id ?? "", {
                    shouldDirty: true,
                    shouldValidate: form.formState.isSubmitted,
                  });
                  // Project baru mengikuti divisi sales. Edit tetap mendukung koreksi.
                  setValue("sales_division_id", option?.divisionId ?? null, {
                    shouldDirty: true,
                  });
                }}
              />
            </FormField>
            <FormField
              id="pf-division"
              label={PROJECT_LABELS.sales_division_id}
              error={errors.sales_division_id?.message}
            >
              {!project && !renewal ? (
                <output
                  id="pf-division"
                  className="flex min-h-10 items-center text-sm text-muted-foreground"
                >
                  {sales?.hint ?? "Mengikuti sales"}
                </output>
              ) : (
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
              )}
            </FormField>
            <div className="mt-2 sm:col-span-2">
              <h3 className="mb-2 text-base font-semibold">
                Detail Tambahan (opsional)
              </h3>
              <div className="space-y-1">
                <Disclosure
                  label="Jenis Deal dan Catatan"
                  open={Boolean(
                    project || renewal || errors.deal_type || errors.notes,
                  )}
                >
                  <div className="grid gap-4 pt-2 pb-4 sm:grid-cols-2 [&>*]:min-w-0">
                    <FormField
                      className="sm:col-span-2"
                      id="pf-deal-type"
                      label={PROJECT_LABELS.deal_type}
                      error={errors.deal_type?.message}
                    >
                      <Controller
                        control={control}
                        name="deal_type"
                        render={({ field }) => (
                          <Select
                            value={field.value ?? NONE}
                            onValueChange={(next) =>
                              field.onChange(
                                next === NONE ? null : (next as DealType),
                              )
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
                    {services.quote && <RenewalFields {...services.quote} />}
                    {services.checking && (
                      <Skeleton className="h-9 sm:col-span-2" />
                    )}
                    {services.lookupError && (
                      <QueryError
                        error={services.lookupError}
                        onRetry={services.retry}
                      />
                    )}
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
                  </div>
                </Disclosure>
                <Disclosure
                  label="Nilai, Target Close, Stage, dan Status"
                  open={Boolean(
                    project ||
                      renewal ||
                      errors.deal_value ||
                      errors.deal_currency ||
                      errors.target_close_month ||
                      errors.stage_keys ||
                      errors.funnel_status,
                  )}
                >
                  <div className="grid gap-4 pt-2 pb-4 sm:grid-cols-2 [&>*]:min-w-0">
                    <FormField
                      id="pf-deal"
                      label={PROJECT_LABELS.deal_value}
                      error={
                        (serviceError?.id === "pf-deal"
                          ? serviceError.message
                          : undefined) ??
                        errors.deal_value?.message ??
                        errors.deal_currency?.message
                      }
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
                                if (next === "IDR" || next === "USD")
                                  field.onChange(next);
                              }}
                              aria-label="Mata Uang Deal"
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
                      label={PROJECT_LABELS.target_close_month}
                      error={errors.target_close_month?.message}
                    >
                      <div className="flex items-center gap-2">
                        <Input
                          id="pf-target-close"
                          type="month"
                          {...register("target_close_month", {
                            setValueAs: (v: string | null) => (v ? v : null),
                          })}
                        />
                        {targetClose && (
                          <TargetClose value={targetClose} quarterOnly />
                        )}
                      </div>
                    </FormField>
                    <FormField
                      id="pf-stages"
                      label="Stage"
                      error={errors.stage_keys?.message}
                      hint={
                        project
                          ? "Stage yang dihapus tetap tercatat di Riwayat Perubahan."
                          : undefined
                      }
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
                      label={PROJECT_LABELS.funnel_status}
                      error={errors.funnel_status?.message}
                      hint={
                        project
                          ? "Perubahan status berlaku untuk TPS dan PS."
                          : undefined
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
                                next === FOLLOW_STAGES
                                  ? undefined
                                  : (next as FunnelStatus),
                              )
                            }
                          >
                            <SelectTrigger id="pf-status" className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {project ? null : (
                                <SelectItem value={FOLLOW_STAGES}>
                                  Ikuti stage
                                </SelectItem>
                              )}
                              {FUNNEL_STATUSES.map((status) => (
                                <SelectItem key={status} value={status}>
                                  <span className={funnelText[status]}>
                                    {FUNNEL_STATUS_LABELS[status]}
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      />
                    </FormField>
                  </div>
                  {services.won && (
                    <WonServices
                      {...services.won}
                      currency={currency}
                      error={serviceError}
                    />
                  )}
                  {services.notice && (
                    <p className="pb-4 text-sm text-muted-foreground">
                      {services.notice}
                    </p>
                  )}
                </Disclosure>
                <Disclosure
                  label="BANT dan POC"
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
                  <div className="grid gap-4 pt-2 pb-4 sm:grid-cols-2 [&>*]:min-w-0">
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
                              onValueChange={(value) =>
                                field.onChange(value || null)
                              }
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
                              onValueChange={(value) =>
                                field.onChange(value || null)
                              }
                              onBlur={field.onBlur}
                              ref={field.ref}
                            />
                          )}
                        />
                      </FormField>
                    </div>
                    <FormField
                      id="pf-poc-result"
                      label={PROJECT_LABELS.poc_result}
                      error={errors.poc_result?.message}
                    >
                      <Controller
                        control={control}
                        name="poc_result"
                        render={({ field }) => (
                          <Select
                            value={field.value ?? NONE}
                            onValueChange={(next) =>
                              field.onChange(
                                next === NONE ? null : (next as PocResult),
                              )
                            }
                          >
                            <SelectTrigger
                              id="pf-poc-result"
                              className="w-full"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NONE}>
                                Belum ada hasil
                              </SelectItem>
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
                  label="Distributor, Registrasi, dan Lisensi"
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
                  <div className="grid gap-4 pt-2 pb-4 sm:grid-cols-2 [&>*]:min-w-0">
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
                      label="Registrasi Deal"
                      error={errors.deal_reg?.message}
                    >
                      <Input
                        id="pf-deal-reg"
                        maxLength={DEAL_REG_MAX}
                        autoComplete="off"
                        {...register("deal_reg")}
                      />
                    </FormField>
                    {!services.hideLicense && (
                      <FormField
                        id="pf-license-end"
                        label={PROJECT_LABELS.license_end}
                        error={errors.license_end?.message}
                      >
                        <Controller
                          control={control}
                          name="license_end"
                          render={({ field }) => (
                            <DateInput
                              id="pf-license-end"
                              value={field.value ?? ""}
                              onValueChange={(value) =>
                                field.onChange(value || null)
                              }
                              onBlur={field.onBlur}
                              ref={field.ref}
                            />
                          )}
                        />
                      </FormField>
                    )}
                  </div>
                </Disclosure>
              </div>
            </div>
          </>
        )}
        {(errors.root?.server?.message ||
          (errors.root?.services && services.error && !serviceError)) && (
          <p
            role="alert"
            className="col-span-full text-sm text-destructive"
            ref={(node) => {
              node?.scrollIntoView({ block: "nearest" });
            }}
          >
            {errors.root?.server?.message ?? services.error}
          </p>
        )}
      </form>
      <DialogFooter className="flex-row flex-wrap items-center justify-end px-4 pb-4 pt-1 sm:pb-6 max-sm:[&>button]:px-3 max-sm:[&>button]:min-h-11 sm:px-6">
        <span
          role="status"
          className="mr-auto text-muted-foreground text-xs empty:hidden max-sm:w-full"
        >
          {!mutation.isPending && pendingAction}
        </span>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={mutation.isPending}>
            Batal
          </Button>
        </DialogClose>
        <Button
          type="submit"
          aria-busy={mutation.isPending}
          form="project-form"
          disabled={!!pendingAction}
        >
          <SaveLabel
            saved={false}
            pending={mutation.isPending}
            label={
              joining
                ? "Gabung ke deal"
                : project
                  ? "Simpan perubahan"
                  : renewal
                    ? "Buat renewal"
                    : "Simpan project"
            }
          />
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}
