import { zodResolver } from "@hookform/resolvers/zod";
import {
  personnelCreateSchema,
  personnelUpdateSchema,
  STAFF_PRODUCT_MESSAGE,
} from "@shared/schemas/personnel";
import type { PersonnelView, ProductView, TenantRef } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormDialog } from "@/components/form-dialog";
import { QueryError } from "@/components/query-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { tenantProductsQueryOptions } from "@/lib/tenants";
import { applyServerError, FormField } from "./form-field";
import { ProductChecklist } from "./product-checklist";

function useInvalidatePersonnel() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all });
    // Keanggotaan baru mengubah jumlah anggota dan daftar anggota Tenant.
    await queryClient.invalidateQueries({ queryKey: queryKeys.tenants.all });
    await queryClient.invalidateQueries({ queryKey: queryKeys.me });
  };
}

function RoleSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | undefined;
  onChange: (value: "staff" | "manager") => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => onChange(next as "staff" | "manager")}
    >
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder="Pilih role" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="staff">Staff (TPS)</SelectItem>
        <SelectItem value="manager">Manager</SelectItem>
      </SelectContent>
    </Select>
  );
}

const CREATE_FIELDS = [
  "full_name",
  "short_name",
  "title",
  "email",
  "role",
  "is_admin",
  "tenant_id",
  "product_ids",
] as const;

/** Nilai Select Tim untuk "tanpa tim" (Radix Select menolak string kosong). */
const NO_TENANT = "none";

/**
 * Tambah personnel (admin). Tim opsional: tanpa Tim, personnel dibuat tanpa
 * keanggotaan dan `product_ids` tidak dikirim. Dengan Tim, staff wajib memilih
 * minimal 1 produk aktif Tim itu.
 */
export function PersonnelCreateDialog({
  open,
  onOpenChange,
  tenantOptions,
  canManageProducts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Tim yang bisa dipilih (Tenant_Akses Admin_Global). */
  tenantOptions: TenantRef[];
  canManageProducts: boolean;
}) {
  const invalidate = useInvalidatePersonnel();
  const form = useForm({
    resolver: zodResolver(personnelCreateSchema),
    defaultValues: {
      full_name: "",
      short_name: "",
      title: "",
      email: "",
      role: "staff",
      is_admin: false,
      tenant_id: undefined,
      product_ids: [],
    },
  });
  const { register, handleSubmit, reset, setError, control, watch, setValue } =
    form;
  const errors = form.formState.errors;

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: (
      values: Parameters<typeof api.api.personnel.$post>[0]["json"],
    ) => unwrap(api.api.personnel.$post({ json: values })),
    onSuccess: async (created) => {
      toast.success(`${created.full_name} ditambahkan.`);
      await invalidate();
      onOpenChange(false);
    },
    onError: (error) => applyServerError(error, setError, CREATE_FIELDS),
  });

  const role = watch("role");
  const tenantId = watch("tenant_id");
  const productsQuery = useQuery({
    ...tenantProductsQueryOptions(tenantId ?? ""),
    enabled: open && tenantId !== undefined,
  });
  const products: ProductView[] = productsQuery.data ?? [];
  const noProducts =
    tenantId !== undefined && productsQuery.isSuccess && products.length === 0;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
      className="sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>Tambah personnel</DialogTitle>
        <DialogDescription>
          Hanya email @berca.co.id yang terdaftar di sini yang bisa login.
        </DialogDescription>
      </DialogHeader>
      <form
        id="personnel-create-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit((values) => {
          // Tanpa Tim, `tenant_id` dan `product_ids` tidak dikirim sama sekali.
          const { tenant_id, product_ids, ...profile } = values;
          mutation.mutate(
            tenant_id === undefined
              ? profile
              : { ...profile, tenant_id, product_ids },
          );
        })}
      >
        <FormField
          id="pc-full-name"
          label="Nama lengkap"
          error={errors.full_name?.message}
        >
          <Input id="pc-full-name" autoFocus {...register("full_name")} />
        </FormField>
        <FormField
          id="pc-short-name"
          label="Nama panggilan"
          error={errors.short_name?.message}
        >
          <Input id="pc-short-name" {...register("short_name")} />
        </FormField>
        <FormField
          id="pc-email"
          label="Email"
          error={errors.email?.message}
          className="sm:col-span-2"
        >
          <Input
            id="pc-email"
            type="email"
            placeholder="nama@berca.co.id"
            {...register("email")}
          />
        </FormField>
        <FormField
          id="pc-title"
          label="Jabatan (opsional)"
          error={errors.title?.message}
        >
          <Input id="pc-title" {...register("title")} />
        </FormField>
        <FormField id="pc-role" label="Role" error={errors.role?.message}>
          <Controller
            control={control}
            name="role"
            render={({ field }) => (
              <RoleSelect
                id="pc-role"
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </FormField>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Controller
            control={control}
            name="is_admin"
            render={({ field }) => (
              <Checkbox
                id="pc-is-admin"
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
            )}
          />
          <Label htmlFor="pc-is-admin" className="font-normal">
            Admin aplikasi (kelola user, master data, dan settings)
          </Label>
        </div>
        <FormField
          id="pc-tenant"
          label="Tim (opsional)"
          error={errors.tenant_id?.message}
          hint="Tanpa tim, personnel belum bisa membuka data sampai ditambahkan ke tim di Settings > Tim."
          className="sm:col-span-2"
        >
          <Controller
            control={control}
            name="tenant_id"
            render={({ field }) => (
              <Select
                value={field.value ?? NO_TENANT}
                onValueChange={(next) => {
                  field.onChange(next === NO_TENANT ? undefined : next);
                  setValue("product_ids", []);
                }}
              >
                <SelectTrigger id="pc-tenant" className="w-full">
                  <SelectValue placeholder="Pilih tim" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TENANT}>Tanpa tim</SelectItem>
                  {tenantOptions.map((tenant) => (
                    <SelectItem key={tenant.id} value={tenant.id}>
                      {tenant.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        <FormField
          label={
            tenantId !== undefined && role === "staff"
              ? "Produk yang dipegang"
              : "Produk (opsional)"
          }
          error={errors.product_ids?.message}
          className="sm:col-span-2"
        >
          {tenantId === undefined ? (
            <p className="text-muted-foreground text-sm">
              Pilih tim dulu untuk memilih produk.
            </p>
          ) : productsQuery.isPending ? (
            <Skeleton className="h-16" />
          ) : productsQuery.isError ? (
            <QueryError
              error={productsQuery.error}
              onRetry={() => void productsQuery.refetch()}
            />
          ) : noProducts ? (
            <Alert>
              <AlertDescription>
                {role === "staff" ? `${STAFF_PRODUCT_MESSAGE} ` : ""}
                Belum ada produk aktif.{" "}
                {canManageProducts ? (
                  <Link
                    to="/settings"
                    search={{ tab: "products" }}
                    className="underline"
                  >
                    Tambahkan produk di Settings &gt; Master Data
                  </Link>
                ) : (
                  "Minta manager menambahkan produk di Settings > Master Data."
                )}
              </AlertDescription>
            </Alert>
          ) : (
            <Controller
              control={control}
              name="product_ids"
              render={({ field }) => (
                <ProductChecklist
                  idPrefix="pc-product"
                  products={products}
                  value={field.value ?? []}
                  onChange={field.onChange}
                />
              )}
            />
          )}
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
          form="personnel-create-form"
          disabled={
            mutation.isPending ||
            (tenantId !== undefined && role === "staff" && noProducts)
          }
        >
          {mutation.isPending ? "Menyimpan..." : "Simpan"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

const EDIT_FIELDS = [
  "full_name",
  "short_name",
  "title",
  "email",
  "role",
  "is_admin",
] as const;

/** Edit profil personnel (admin). Email terkunci jika akun sudah tertaut. */
export function PersonnelEditDialog({
  person,
  onOpenChange,
}: {
  /** `null` berarti dialog tertutup. */
  person: PersonnelView | null;
  onOpenChange: (open: boolean) => void;
}) {
  const invalidate = useInvalidatePersonnel();
  const form = useForm({
    resolver: zodResolver(personnelUpdateSchema),
  });
  const { register, handleSubmit, reset, setError, control } = form;
  const errors = form.formState.errors;
  const linked = person?.linked ?? false;

  useEffect(() => {
    if (person) {
      reset({
        full_name: person.full_name,
        short_name: person.short_name,
        title: person.title ?? "",
        email: person.email,
        role: person.role,
        is_admin: person.is_admin,
      });
    }
  }, [person, reset]);

  const mutation = useMutation({
    mutationFn: (
      values: Parameters<
        (typeof api.api.personnel)[":id"]["$patch"]
      >[0]["json"],
    ) => {
      if (!person) throw new Error("Personnel tidak dipilih.");
      return unwrap(
        api.api.personnel[":id"].$patch({
          param: { id: person.id },
          json: values,
        }),
      );
    },
    onSuccess: async (updated) => {
      toast.success(`${updated.full_name} diperbarui.`);
      await invalidate();
      onOpenChange(false);
    },
    onError: (error) => applyServerError(error, setError, EDIT_FIELDS),
  });

  return (
    <FormDialog
      open={person !== null}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
      className="sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>Edit personnel</DialogTitle>
        <DialogDescription>
          Penugasan produk diatur lewat aksi "Atur produk".
        </DialogDescription>
      </DialogHeader>
      <form
        id="personnel-edit-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <FormField
          id="pe-full-name"
          label="Nama lengkap"
          error={errors.full_name?.message}
        >
          <Input id="pe-full-name" {...register("full_name")} />
        </FormField>
        <FormField
          id="pe-short-name"
          label="Nama panggilan"
          error={errors.short_name?.message}
        >
          <Input id="pe-short-name" {...register("short_name")} />
        </FormField>
        <FormField
          id="pe-email"
          label="Email"
          error={errors.email?.message}
          hint={
            linked
              ? "Email terkunci karena akun sudah tertaut ke login."
              : undefined
          }
          className="sm:col-span-2"
        >
          <Input
            id="pe-email"
            type="email"
            {...register("email", { disabled: linked })}
          />
        </FormField>
        <FormField
          id="pe-title"
          label="Jabatan (opsional)"
          error={errors.title?.message}
        >
          <Input id="pe-title" {...register("title")} />
        </FormField>
        <FormField id="pe-role" label="Role" error={errors.role?.message}>
          <Controller
            control={control}
            name="role"
            render={({ field }) => (
              <RoleSelect
                id="pe-role"
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </FormField>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Controller
            control={control}
            name="is_admin"
            render={({ field }) => (
              <Checkbox
                id="pe-is-admin"
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true)}
              />
            )}
          />
          <Label htmlFor="pe-is-admin" className="font-normal">
            Admin aplikasi
          </Label>
        </div>
      </form>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          type="submit"
          form="personnel-edit-form"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Menyimpan..." : "Simpan"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

/** Atur produk yang dipegang personnel (manager dan admin). */
export function PersonnelProductsDialog({
  person,
  onOpenChange,
  allProducts,
  tenantOptions,
  canManageProducts,
}: {
  person: PersonnelView | null;
  onOpenChange: (open: boolean) => void;
  /** Semua produk Tenant terpilih, termasuk nonaktif (supaya penugasan lama tetap tampil). */
  allProducts: ProductView[];
  /**
   * Tenant tempat personnel menjadi Anggota aktif dan actor boleh mengatur
   * produk. Penugasan produk selalu per Tenant, jadi `tenant_id` dikirim.
   */
  tenantOptions: TenantRef[];
  canManageProducts: boolean;
}) {
  const invalidate = useInvalidatePersonnel();
  const [chosenTenant, setChosenTenant] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const tenantId = tenantOptions.some((t) => t.id === chosenTenant)
    ? chosenTenant
    : (tenantOptions[0]?.id ?? null);
  const products = allProducts.filter((p) => p.tenant.id === tenantId);
  // Produk Tenant ini yang sudah dipegang personnel.
  const heldHere = (person?.product_ids ?? []).filter((id) =>
    products.some((p) => p.id === id),
  );

  // Kunci string supaya efek tidak jalan ulang hanya karena identitas array.
  const heldKey = `${tenantId ?? ""}|${heldHere.join(",")}`;
  useEffect(() => {
    if (person) {
      const ids = heldKey.split("|")[1] ?? "";
      setSelected(ids ? ids.split(",") : []);
      setFieldError(null);
    }
  }, [person, heldKey]);

  const mutation = useMutation({
    mutationFn: (productIds: string[]) => {
      if (!person) throw new Error("Personnel tidak dipilih.");
      if (!tenantId) throw new Error("Pilih tim terlebih dahulu.");
      return unwrap(
        api.api.personnel[":id"].products.$put({
          param: { id: person.id },
          json: { tenant_id: tenantId, product_ids: productIds },
        }),
      );
    },
    onSuccess: async (updated) => {
      toast.success(`Produk ${updated.short_name} diperbarui.`);
      await invalidate();
      onOpenChange(false);
    },
    onError: (error) =>
      applyServerError(
        error,
        (_name, { message }) => setFieldError(message ?? null),
        ["product_ids"] as const,
      ),
  });

  const activeIds = new Set(products.filter((p) => p.active).map((p) => p.id));
  const activeSelected = selected.filter((id) => activeIds.has(id)).length;
  const staffWithoutProduct = person?.role === "staff" && activeSelected === 0;
  // Dibandingkan sebagai set: urutan centang tidak dianggap perubahan.
  const initialIds = new Set(heldHere);
  const selectedIds = new Set(selected);
  const dirty =
    selectedIds.size !== initialIds.size ||
    [...selectedIds].some((id) => !initialIds.has(id));

  return (
    <FormDialog
      open={person !== null}
      onOpenChange={onOpenChange}
      dirty={dirty}
      pending={mutation.isPending}
    >
      <DialogHeader>
        <DialogTitle>Atur produk {person?.short_name}</DialogTitle>
        <DialogDescription>
          {person?.role === "staff"
            ? STAFF_PRODUCT_MESSAGE
            : "Manager boleh tanpa produk."}
        </DialogDescription>
      </DialogHeader>
      {tenantOptions.length > 1 ? (
        <FormField id="pp-tenant" label="Tim">
          <Select
            value={tenantId ?? undefined}
            onValueChange={(next) => setChosenTenant(next)}
          >
            <SelectTrigger id="pp-tenant" className="w-full">
              <SelectValue placeholder="Pilih tim" />
            </SelectTrigger>
            <SelectContent>
              {tenantOptions.map((tenant) => (
                <SelectItem key={tenant.id} value={tenant.id}>
                  {tenant.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null}
      {activeIds.size === 0 && selected.length === 0 ? (
        <Alert>
          <AlertDescription>
            Belum ada produk aktif.{" "}
            {canManageProducts ? (
              <Link
                to="/settings"
                search={{ tab: "products" }}
                className="underline"
              >
                Tambahkan produk di Settings &gt; Master Data
              </Link>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : (
        <ProductChecklist
          idPrefix="pp-product"
          products={products}
          value={selected}
          onChange={(next) => {
            setSelected(next);
            setFieldError(null);
          }}
        />
      )}
      {fieldError || staffWithoutProduct ? (
        <p className="text-destructive text-xs" role="alert">
          {fieldError ?? STAFF_PRODUCT_MESSAGE}
        </p>
      ) : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          disabled={mutation.isPending || staffWithoutProduct}
          onClick={() => mutation.mutate(selected)}
        >
          {mutation.isPending ? "Menyimpan..." : "Simpan"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}
