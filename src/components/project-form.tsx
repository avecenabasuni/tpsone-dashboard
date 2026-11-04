import { zodResolver } from "@hookform/resolvers/zod";
import type { BantKey } from "@shared/bant";
import {
  NOTES_MAX,
  POC_DECISION_LABELS,
  POC_DECISIONS,
  PRIORITIES,
  PRIORITY_LABELS,
  PROJECT_PRODUCT_MESSAGE,
  projectCreateSchema,
} from "@shared/schemas/project";
import type { MeResponse, PersonnelProduct, ProjectView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import {
  divisionsQueryOptions,
  personnelQueryOptions,
} from "@/lib/master-data";
import { queryKeys } from "@/lib/query-keys";
import { BantToggleGroup } from "./bant-toggle-group";
import type { EntityOption } from "./entity-combobox";
import { applyServerError, FormField } from "./form-field";
import { CustomerCombobox, SalesCombobox } from "./master-comboboxes";
import { MoneyInput } from "./money-input";
import { ProductChecklist } from "./product-checklist";

type FormInput = z.input<typeof projectCreateSchema>;
type FormOutput = z.output<typeof projectCreateSchema>;

const NONE = "__none__";

const FIELDS = [
  "customer_id",
  "owner_id",
  "product_ids",
  "sales_person_id",
  "sales_division_id",
  "deal_value_idr",
  "bant_budget",
  "bant_authority",
  "bant_need",
  "bant_timeline",
  "priority",
  "poc_decision",
  "poc_start",
  "poc_end",
  "notes",
] as const;

function defaultsFor(project: ProjectView | null, ownerId: string): FormInput {
  return {
    customer_id: project?.customer.id ?? "",
    owner_id: project?.owner.id ?? ownerId,
    product_ids: project?.product_ids ?? [],
    sales_person_id: project?.sales_person?.id ?? null,
    sales_division_id: project?.sales_division?.id ?? null,
    deal_value_idr: project?.deal_value_idr ?? 0,
    bant_budget: project?.bant_budget === 25 ? 25 : 0,
    bant_authority: project?.bant_authority === 25 ? 25 : 0,
    bant_need: project?.bant_need === 25 ? 25 : 0,
    bant_timeline: project?.bant_timeline === 25 ? 25 : 0,
    priority: project?.priority ?? null,
    poc_decision: project?.poc_decision ?? null,
    poc_start: project?.poc_start ?? null,
    poc_end: project?.poc_end ?? null,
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
  const queryClient = useQueryClient();
  const canPickOwner = me.permissions.manageAllRecords;
  const selfId = me.actor.personnelId;
  const { data: personnel = [] } = useQuery({
    ...personnelQueryOptions(false),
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
        : unwrap(api.api.projects.$post({ json: body }));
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
    onError: (error) => applyServerError(error, setError, FIELDS),
  });

  const ownerHasNoProducts =
    ownerId !== "" && productChoices.length === 0 && personnel.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {project ? "Edit project" : "Tambah project"}
          </DialogTitle>
          <DialogDescription>
            Customer dan sales bisa dicari atau ditambahkan langsung.
          </DialogDescription>
        </DialogHeader>
        <form
          id="project-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
        >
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
            label="Sales (opsional)"
            error={errors.sales_person_id?.message}
          >
            <SalesCombobox
              id="pf-sales"
              value={sales}
              allowClear
              onChange={(option) => {
                setSales(option);
                setValue("sales_person_id", option?.id ?? null);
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
            label="Deal value"
            error={errors.deal_value_idr?.message}
          >
            <Controller
              control={control}
              name="deal_value_idr"
              render={({ field }) => (
                <MoneyInput
                  id="pf-deal"
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                  invalid={errors.deal_value_idr !== undefined}
                />
              )}
            />
          </FormField>

          <FormField
            id="pf-priority"
            label="Priority"
            error={errors.priority?.message}
          >
            <Controller
              control={control}
              name="priority"
              render={({ field }) => (
                <Select
                  value={field.value ?? NONE}
                  onValueChange={(next) =>
                    field.onChange(next === NONE ? null : next)
                  }
                >
                  <SelectTrigger id="pf-priority" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {PRIORITIES.map((priority) => (
                      <SelectItem key={priority} value={priority}>
                        {PRIORITY_LABELS[priority]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
            id="pf-poc-decision"
            label="POC decision"
            error={errors.poc_decision?.message}
          >
            <Controller
              control={control}
              name="poc_decision"
              render={({ field }) => (
                <Select
                  value={field.value ?? NONE}
                  onValueChange={(next) =>
                    field.onChange(next === NONE ? null : next)
                  }
                >
                  <SelectTrigger id="pf-poc-decision" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {POC_DECISIONS.map((decision) => (
                      <SelectItem key={decision} value={decision}>
                        {POC_DECISION_LABELS[decision]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="submit"
            form="project-form"
            disabled={mutation.isPending || ownerHasNoProducts}
          >
            {mutation.isPending ? "Menyimpan..." : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
