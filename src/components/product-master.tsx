import { zodResolver } from "@hookform/resolvers/zod";
import {
  DEFAULT_PRODUCT_COLOR,
  productCreateSchema,
} from "@shared/schemas/product";
import type { ProductView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { SaveLabel } from "@/components/save-label";
import { SettingsTable } from "@/components/settings-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { productsQueryOptions } from "@/lib/master-data";
import { meQueryOptions } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";
import { creatableTenants, useTenantField } from "@/lib/tenant-create";
import { ConfirmDialog } from "./confirm-dialog";
import { applyServerError, FormField } from "./form-field";
import { ProductBadge } from "./product-badge";
import { TenantField } from "./tenant-field";

type ProductFormValues = { name: string; color: string };

function ProductDialog({
  open,
  onOpenChange,
  product,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` untuk produk baru. */
  product: ProductView | null;
}) {
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions);
  const tenantField = useTenantField(me.data, "manage_products");
  const form = useForm({
    resolver: zodResolver(productCreateSchema),
    defaultValues: { name: "", color: DEFAULT_PRODUCT_COLOR },
  });
  const { register, handleSubmit, reset, setError, watch, setValue } = form;
  const errors = form.formState.errors;

  useEffect(() => {
    if (open) {
      reset({
        name: product?.name ?? "",
        color: product?.color ?? DEFAULT_PRODUCT_COLOR,
      });
    }
  }, [open, product, reset]);

  const mutation = useMutation({
    mutationFn: (values: ProductFormValues) =>
      product
        ? unwrap(
            api.api.products[":id"].$patch({
              param: { id: product.id },
              json: values,
            }),
          )
        : unwrap(
            api.api.products.$post({
              json: { ...values, tenant_id: tenantField.tenantId ?? undefined },
            }),
          ),
    onSuccess: async () => {
      toast.success(product ? "Produk diperbarui." : "Produk ditambahkan.");
      await queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.personnel.all,
      });
      onOpenChange(false);
    },
    onError: (error) =>
      applyServerError(error, setError, ["name", "color"] as const),
  });

  const color = watch("color") ?? DEFAULT_PRODUCT_COLOR;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
    >
      <DialogHeader>
        <DialogTitle>{product ? "Edit produk" : "Tambah produk"}</DialogTitle>
        <DialogDescription>
          Produk ini bisa dipilih saat menugaskan anggota tim atau mengisi data
          project.
        </DialogDescription>
      </DialogHeader>
      <form
        id="product-form"
        className="flex flex-col gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        {!product && tenantField.visible ? (
          <TenantField
            id="product-tenant"
            value={tenantField.tenantId}
            options={tenantField.options}
            onChange={tenantField.setTenantId}
          />
        ) : null}
        <FormField id="product-name" label="Nama" error={errors.name?.message}>
          <Input
            id="product-name"
            placeholder="Contoh: Veeam"
            autoFocus
            {...register("name")}
          />
        </FormField>
        <FormField
          id="product-color"
          label="Warna"
          error={errors.color?.message}
        >
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Pilih warna"
              className="h-9 w-12 cursor-pointer rounded-md border bg-transparent p-1"
              value={
                /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_PRODUCT_COLOR
              }
              onChange={(event) =>
                setValue("color", event.target.value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            />
            <Input id="product-color" {...register("color")} />
          </div>
        </FormField>
      </form>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          aria-busy={mutation.isPending}
          type="submit"
          form="product-form"
          disabled={mutation.isPending}
        >
          <SaveLabel
            pending={mutation.isPending}
            saved={false}
            label="Simpan"
          />
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

type PendingAction =
  | { kind: "toggle"; product: ProductView }
  | { kind: "delete"; product: ProductView };

/** Settings > Master Data > Produk. Untuk manager dan admin. */
export function ProductMaster() {
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, refetch } = useQuery(
    productsQueryOptions(false),
  );
  const me = useQuery(meQueryOptions);
  const canAdd = creatableTenants(me.data, "manage_products").length > 0;
  const multiTenant = useMultiTenant();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ProductView | null>(null);
  const [action, setAction] = useState<PendingAction | null>(null);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
    await queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all });
  };

  const toggleMutation = useMutation({
    mutationFn: (product: ProductView) =>
      unwrap(
        api.api.products[":id"].$patch({
          param: { id: product.id },
          json: { active: !product.active },
        }),
      ),
    onSuccess: async (updated) => {
      toast.success(
        updated.active ? "Produk diaktifkan." : "Produk dinonaktifkan.",
      );
      await invalidate();
      setAction(null);
    },
    onError: (err) => {
      toastApiError(err);
      setAction(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (product: ProductView) =>
      unwrap(api.api.products[":id"].$delete({ param: { id: product.id } })),
    onSuccess: async () => {
      toast.success("Produk dihapus.");
      await invalidate();
      setAction(null);
    },
    onError: (err) => {
      toastApiError(err);
      setAction(null);
    },
  });

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 @lg:flex-row @lg:items-center @lg:justify-between">
        <header className="grid min-w-0 gap-1">
          <h2 className="font-semibold text-lg">Produk</h2>
          <p className="text-xs text-muted-foreground">
            Produk nonaktif tetap tampil di data lama dan tidak bisa dipilih
            untuk project baru.
          </p>
        </header>
        {canAdd ? (
          <Button className="@lg:w-52" onClick={openCreate}>
            <Plus aria-hidden /> Tambah produk
          </Button>
        ) : null}
      </div>

      {isPending ? (
        <LoadingBlock label="Memuat produk…">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </LoadingBlock>
      ) : isError ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : data.length === 0 ? (
        <EmptyState
          title="Belum ada produk"
          description={
            canAdd
              ? "Tambahkan produk agar bisa dipilih saat membuat project dan menugaskan anggota tim."
              : "Produk akan muncul setelah ditambahkan oleh pengelola tim."
          }
          action={
            canAdd ? (
              <Button size="sm" onClick={openCreate}>
                <Plus />
                Tambah produk pertama
              </Button>
            ) : undefined
          }
        />
      ) : (
        <SettingsTable rows={data} noun="produk">
          {(visibleRows) => (
            <Table className="max-sm:table-fixed">
              <TableHeader>
                <TableRow>
                  {multiTenant ? (
                    <TableHead className="hidden sm:table-cell">Tim</TableHead>
                  ) : null}
                  <TableHead>Produk</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead className="w-16 sm:w-12">
                    <span className="sr-only">Aksi</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((product) => (
                  <TableRow key={product.id}>
                    {multiTenant ? (
                      <TableCell className="hidden sm:table-cell">
                        {product.tenant.name}
                      </TableCell>
                    ) : null}
                    <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                      <ProductBadge
                        className="max-sm:max-w-full max-sm:whitespace-normal max-sm:wrap-anywhere"
                        name={product.name}
                        color={product.color}
                        active={product.active}
                      />
                      <div className="mt-1 text-xs text-muted-foreground sm:hidden">
                        {multiTenant ? (
                          <span className="block">{product.tenant.name}</span>
                        ) : null}
                        {product.active ? "Aktif" : "Nonaktif"}
                      </div>
                    </TableCell>

                    <TableCell className="hidden sm:table-cell">
                      {product.active ? (
                        <span className="text-muted-foreground">Aktif</span>
                      ) : (
                        <Badge variant="outline">Nonaktif</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconAction
                            variant="ghost"
                            label={`Aksi untuk ${product.name}`}
                          >
                            <MoreHorizontal />
                          </IconAction>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => {
                              setEditing(product);
                              setDialogOpen(true);
                            }}
                          >
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              setAction({ kind: "toggle", product })
                            }
                          >
                            {product.active ? "Nonaktifkan" : "Aktifkan"}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() =>
                              setAction({ kind: "delete", product })
                            }
                          >
                            Hapus
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SettingsTable>
      )}

      <ProductDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        product={editing}
      />

      <ConfirmDialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
        title={
          action?.kind === "delete"
            ? `Hapus ${action.product.name}?`
            : action?.product.active
              ? `Nonaktifkan ${action.product.name}?`
              : `Aktifkan ${action?.product.name ?? ""}?`
        }
        description={
          action?.kind === "delete"
            ? "Produk dihapus permanen. Produk yang masih dipakai tidak dapat dihapus; nonaktifkan saja."
            : action?.product.active
              ? "Produk tidak lagi muncul sebagai pilihan baru, tetapi tetap tampil di data lama."
              : "Produk kembali muncul sebagai pilihan."
        }
        confirmLabel={
          action?.kind === "delete"
            ? "Hapus"
            : action?.product.active
              ? "Nonaktifkan"
              : "Aktifkan"
        }
        destructive={action?.kind === "delete"}
        pending={toggleMutation.isPending || deleteMutation.isPending}
        onConfirm={() => {
          if (!action) return;
          if (action.kind === "delete") {
            deleteMutation.mutate(action.product);
          } else {
            toggleMutation.mutate(action.product);
          }
        }}
      />
    </div>
  );
}
