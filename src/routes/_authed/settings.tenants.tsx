import { SettingsTable } from "@/components/settings-table";
// Settings > Tim (Admin_Global): daftar Tenant, buat, rename, arsip, aktifkan
// kembali (dengan pratinjau), dan hapus permanen dengan verifikasi berlapis.
// Server tetap menegakkan izin dan semua aturan.

import { zodResolver } from "@hookform/resolvers/zod";
import { type TeamBody, teamBodySchema } from "@shared/schemas/tenant";
import {
  TEAM_DIVISIONS,
  TENANT_DIVISION_LABELS,
  type TeamDivision,
} from "@shared/tenant";
import type { TeamView, TenantDeletePreview } from "@shared/types";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useChildMatches,
} from "@tanstack/react-router";
import { MoreHorizontal, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { applyServerError, FormField } from "@/components/form-field";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { SaveLabel } from "@/components/save-label";
import { SegmentedControl } from "@/components/segmented-control";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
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
import { Label } from "@/components/ui/label";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { errorMessage, toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { tenantsQueryOptions, useRefreshTenants } from "@/lib/tenants";

export const Route = createFileRoute("/_authed/settings/tenants")({
  beforeLoad: ({ context, preload }) => {
    if (!context.me.permissions.manageTenants) {
      if (!preload)
        toast.error("Bagian ini tidak tersedia untuk akun atau tim Anda.");
      throw redirect({ to: "/", replace: true });
    }
  },
  component: TenantsPage,
});

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

const numberFormat = new Intl.NumberFormat("id-ID");

/** Label jumlah di pratinjau hapus permanen, urut sesuai tampilan. */
const DELETE_COUNT_LABELS: {
  key: keyof TenantDeletePreview["counts"];
  label: string;
}[] = [
  { key: "projects", label: "Project (termasuk yang sudah dihapus)" },
  { key: "project_stages", label: "Riwayat Stage" },
  { key: "project_comments", label: "Komentar Deal" },
  { key: "project_attachments", label: "Lampiran Deal (file ikut dihapus)" },
  { key: "activities", label: "Aktivitas" },
  { key: "evidence", label: "Bukti Aktivitas" },
  { key: "products", label: "Produk" },
  { key: "personnel_products", label: "Penugasan Produk" },
  { key: "kpis", label: "KPI Hoshin Plan Marketing dan capaiannya" },
  { key: "memberships", label: "Keanggotaan" },
  { key: "audit_log", label: "Entri Audit" },
];

function TenantsPage() {
  const childMatches = useChildMatches();
  // Halaman anggota (`settings.tenants.$id`) adalah route anak.
  return childMatches.length > 0 ? <Outlet /> : <TenantList />;
}

function TenantList() {
  const { me } = Route.useRouteContext();
  const list = useQuery(tenantsQueryOptions);
  const refresh = useRefreshTenants();
  const [nameDialog, setNameDialog] = useState<{
    open: boolean;
    tenant: TeamView | null;
  }>({ open: false, tenant: null });
  const [archiving, setArchiving] = useState<TeamView | null>(null);
  const [reactivating, setReactivating] = useState<TeamView | null>(null);
  const [deleting, setDeleting] = useState<TeamView | null>(null);

  const archiveMutation = useMutation({
    mutationFn: (tenant: TeamView) =>
      unwrap(
        api.api.tenants[":id"].archive.$post({ param: { id: tenant.id } }),
      ),
    onSuccess: async (archived) => {
      toast.success(`${archived.name} diarsipkan.`);
      setArchiving(null);
      await refresh();
    },
    onError: (error) => {
      toastApiError(error);
      setArchiving(null);
    },
  });

  return (
    <Card className="@container w-full min-w-0 px-(--panel-space)">
      <div className="flex flex-col gap-4 @3xl:flex-row @3xl:items-center @3xl:justify-between">
        <header className="grid min-w-0 gap-1">
          <h2 className="font-semibold text-lg">Tim dan Anggota</h2>
          <p className="text-xs text-muted-foreground">
            Pilih tim untuk melihat anggota dan peran mereka.
          </p>
        </header>
        <div className="flex flex-col gap-2 @sm:flex-row @sm:[&>*]:flex-1 @3xl:[&>*]:flex-none">
          {me.tenants.access.length ? (
            <Button asChild variant="outline">
              <Link to="/team">Lihat Struktur Tim</Link>
            </Button>
          ) : null}
          <Button onClick={() => setNameDialog({ open: true, tenant: null })}>
            <Plus aria-hidden />
            Buat tim
          </Button>
        </div>
      </div>

      {list.isPending ? (
        <LoadingBlock label="Memuat daftar tim…">
          <Skeleton className="h-40" />
        </LoadingBlock>
      ) : list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState
          title="Belum ada tim."
          description="Buat tim pertama untuk mulai mengelola anggota."
        />
      ) : (
        <SettingsTable rows={list.data} noun="tim">
          {(visibleRows) => (
            <Table className="max-md:table-fixed">
              <TableHeader className="hidden md:table-header-group">
                <TableRow>
                  <TableHead>Nama Tim</TableHead>
                  <TableHead className="hidden md:table-cell">
                    Divisi Tim
                  </TableHead>
                  <TableHead className="hidden md:table-cell">Status</TableHead>
                  <TableHead className="hidden text-right md:table-cell">
                    Anggota Aktif
                  </TableHead>
                  <TableHead className="w-16">
                    <span className="sr-only">Aksi</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((tenant) => (
                  <TableRow key={tenant.id}>
                    <TableCell className="whitespace-normal font-medium [overflow-wrap:anywhere]">
                      <Link
                        to="/settings/tenants/$id"
                        params={{ id: tenant.id }}
                        className="control-focus rounded-sm font-semibold text-link underline-offset-4 hover:underline focus-visible:underline"
                      >
                        {tenant.name}
                      </Link>
                      <div className="mt-1 flex flex-wrap gap-x-3 text-muted-foreground text-xs font-normal md:hidden">
                        {tenant.name !==
                          TENANT_DIVISION_LABELS[tenant.division] &&
                          !tenant.name.startsWith(
                            `${TENANT_DIVISION_LABELS[tenant.division]} `,
                          ) && (
                            <span>
                              {TENANT_DIVISION_LABELS[tenant.division]}
                            </span>
                          )}
                        <span>
                          {numberFormat.format(tenant.active_member_count)}{" "}
                          anggota aktif
                        </span>
                        {tenant.status === "archived" ? (
                          <span>
                            Diarsip
                            {tenant.archived_at === null
                              ? ""
                              : ` sejak ${dateFormat.format(tenant.archived_at)}`}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {TENANT_DIVISION_LABELS[tenant.division]}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {tenant.status === "active" ? (
                        <Badge variant="secondary">Aktif</Badge>
                      ) : (
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">Diarsip</Badge>
                          {tenant.archived_at !== null ? (
                            <span className="text-muted-foreground text-xs">
                              sejak {dateFormat.format(tenant.archived_at)}
                            </span>
                          ) : null}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {numberFormat.format(tenant.active_member_count)}
                    </TableCell>
                    <TableCell className="max-md:w-16">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconAction
                            variant="ghost"
                            label={`Aksi untuk ${tenant.name}`}
                          >
                            <MoreHorizontal />
                          </IconAction>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link
                              to="/settings/tenants/$id"
                              params={{ id: tenant.id }}
                            >
                              Anggota
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              setNameDialog({ open: true, tenant })
                            }
                          >
                            Ubah nama atau divisi
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {tenant.status === "active" ? (
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => setArchiving(tenant)}
                            >
                              Arsip
                            </DropdownMenuItem>
                          ) : (
                            <>
                              <DropdownMenuItem
                                onSelect={() => setReactivating(tenant)}
                              >
                                Aktifkan kembali
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => setDeleting(tenant)}
                              >
                                Hapus permanen
                              </DropdownMenuItem>
                            </>
                          )}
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

      <TenantNameDialog
        open={nameDialog.open}
        tenant={nameDialog.tenant}
        onOpenChange={(open) =>
          setNameDialog((current) => ({ ...current, open }))
        }
      />
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={`Arsip ${archiving?.name ?? ""}?`}
        description="Tim diarsip hilang dari pemilih tim semua pengguna dan datanya tidak bisa dibuka. Keanggotaan, peran, penugasan produk, dan data tetap tersimpan, dan tim bisa diaktifkan kembali."
        confirmLabel="Arsip"
        destructive
        pending={archiveMutation.isPending}
        onConfirm={() => {
          if (archiving) archiveMutation.mutate(archiving);
        }}
      />
      <ReactivateDialog
        tenant={reactivating}
        onOpenChange={(open) => {
          if (!open) setReactivating(null);
        }}
      />
      <DeleteDialog
        tenant={deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </Card>
  );
}

/** Dialog buat tim (`tenant` null) atau ganti nama. 409 tampil di field nama. */
function TenantNameDialog({
  open,
  tenant,
  onOpenChange,
}: {
  open: boolean;
  tenant: TeamView | null;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefreshTenants();
  const form = useForm({
    resolver: zodResolver(teamBodySchema),
    defaultValues: { name: "", division: "tps" as TeamDivision },
  });
  const { control, register, handleSubmit, reset, setError } = form;
  const errors = form.formState.errors;

  useEffect(() => {
    if (open) {
      reset({ name: tenant?.name ?? "", division: tenant?.division ?? "tps" });
    }
  }, [open, tenant, reset]);

  const mutation = useMutation({
    mutationFn: (values: TeamBody) =>
      tenant
        ? unwrap(
            api.api.tenants[":id"].$patch({
              param: { id: tenant.id },
              json: values,
            }),
          )
        : unwrap(api.api.tenants.$post({ json: values })),
    onSuccess: async (saved) => {
      toast.success(
        tenant ? `${saved.name} disimpan.` : `${saved.name} dibuat.`,
      );
      onOpenChange(false);
      await refresh();
    },
    onError: (error) =>
      applyServerError(error, setError, ["name", "division"] as const),
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
    >
      <DialogHeader>
        <DialogTitle>{tenant ? "Ubah tim" : "Buat tim"}</DialogTitle>
        <DialogDescription>
          Nama tim unik tanpa membedakan huruf besar dan kecil. TPS dan PS
          memegang deal, Marketing punya Hoshin Plan sendiri tanpa deal.
        </DialogDescription>
      </DialogHeader>
      <form
        id="tenant-name-form"
        className="flex flex-col gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <FormField id="tenant-name" label="Nama" error={errors.name?.message}>
          <Input
            id="tenant-name"
            placeholder="Contoh: TPS 2"
            autoFocus
            {...register("name")}
          />
        </FormField>
        <FormField
          id="tenant-division"
          label="Divisi Tim"
          error={errors.division?.message}
        >
          <Controller
            control={control}
            name="division"
            render={({ field }) => (
              <SegmentedControl
                value={field.value ?? "tps"}
                onChange={field.onChange}
                label="Divisi Tim"
                size="default"
                options={TEAM_DIVISIONS.map((division) => ({
                  value: division,
                  label: TENANT_DIVISION_LABELS[division],
                }))}
              />
            )}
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
          aria-busy={mutation.isPending}
          type="submit"
          form="tenant-name-form"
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

/**
 * Aktifkan kembali Tenant diarsipkan. Pratinjau dimuat dulu supaya admin melihat
 * staff yang keanggotaannya akan dinonaktifkan (Req 16.6) sebelum konfirmasi.
 */
function ReactivateDialog({
  tenant,
  onOpenChange,
}: {
  tenant: TeamView | null;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefreshTenants();
  const preview = useQuery({
    queryKey: queryKeys.tenants.reactivationPreview(tenant?.id ?? ""),
    queryFn: () =>
      unwrap(
        api.api.tenants[":id"]["reactivation-preview"].$get({
          param: { id: tenant?.id ?? "" },
        }),
      ),
    enabled: tenant !== null,
    staleTime: 0,
    gcTime: 0,
  });

  const mutation = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.api.tenants[":id"].reactivate.$post({ param: { id } })),
    onSuccess: async (reactivated) => {
      toast.success(`${reactivated.name} aktif kembali.`);
      onOpenChange(false);
      await refresh();
    },
  });

  useEffect(() => {
    if (tenant === null) mutation.reset();
  }, [tenant, mutation.reset]);

  const deactivations = preview.data?.deactivations ?? [];

  return (
    <Dialog
      open={tenant !== null}
      onOpenChange={(open) => {
        if (!open && mutation.isPending) return;
        onOpenChange(open);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Aktifkan kembali {tenant?.name}?</DialogTitle>
          <DialogDescription>
            Anggota tim kembali mendapat akses dengan peran dan penugasan produk
            yang tersimpan.
          </DialogDescription>
        </DialogHeader>
        {preview.isPending ? (
          <LoadingBlock label="Memuat rincian aktivasi tim…">
            <Skeleton className="h-24" />
          </LoadingBlock>
        ) : preview.isError ? (
          <QueryError
            error={preview.error}
            onRetry={() => void preview.refetch()}
          />
        ) : deactivations.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Tidak ada staff yang keanggotaannya akan dinonaktifkan.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              Staff berikut sudah aktif di tim lain, jadi keanggotaannya di tim
              ini akan dinonaktifkan dan produknya di tim ini dilepas. Project
              open mereka tetap ada; alihkan lewat ganti pemilik sesudahnya.
            </p>
            <SettingsTable rows={deactivations} noun="anggota">
              {(visibleRows) => (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nama Tim</TableHead>
                      <TableHead>Aktif di tim</TableHead>
                      <TableHead className="text-right">Project Open</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleRows.map((item) => (
                      <TableRow key={item.personnel.id}>
                        <TableCell>{item.personnel.full_name}</TableCell>
                        <TableCell>{item.active_in.name}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {numberFormat.format(item.open_projects)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </SettingsTable>
          </div>
        )}
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
            >
              Batal
            </Button>
          </DialogClose>
          <Button
            aria-busy={mutation.isPending}
            disabled={!preview.isSuccess || mutation.isPending}
            onClick={() => {
              if (tenant) mutation.mutate(tenant.id);
            }}
          >
            {mutation.isPending ? "Mengaktifkan kembali…" : "Aktifkan kembali"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Hapus permanen Tenant diarsip (Req 17). Tombol aktif hanya jika nama yang
 * diketik sama persis (tanpa trim, huruf besar/kecil dibedakan) dan
 * pernyataan dicentang. Pesan error server ditampilkan apa adanya.
 */
function DeleteDialog({
  tenant,
  onOpenChange,
}: {
  tenant: TeamView | null;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefreshTenants();
  const [typed, setTyped] = useState("");
  const [understood, setUnderstood] = useState(false);
  const preview = useQuery({
    queryKey: queryKeys.tenants.deletePreview(tenant?.id ?? ""),
    queryFn: () =>
      unwrap(
        api.api.tenants[":id"]["delete-preview"].$get({
          param: { id: tenant?.id ?? "" },
        }),
      ),
    enabled: tenant !== null,
    staleTime: 0,
    gcTime: 0,
  });

  const mutation = useMutation({
    mutationFn: (input: { id: string; confirm_name: string }) =>
      unwrap(
        api.api.tenants[":id"].$delete({
          param: { id: input.id },
          json: { confirm_name: input.confirm_name },
        }),
      ),
    onSuccess: async () => {
      toast.success(`${tenant?.name ?? "Tim"} dihapus permanen.`);
      onOpenChange(false);
      await refresh();
    },
  });

  useEffect(() => {
    if (tenant === null) {
      setTyped("");
      setUnderstood(false);
      mutation.reset();
    }
  }, [tenant, mutation.reset]);

  const name = preview.data?.tenant.name ?? tenant?.name ?? "";
  // Sama persis: tanpa trim dan tanpa mengabaikan huruf besar/kecil.
  const nameMatches = name !== "" && typed === name;
  const canDelete =
    preview.isSuccess && nameMatches && understood && !mutation.isPending;

  return (
    <Dialog
      open={tenant !== null}
      onOpenChange={(open) => {
        if (!open && mutation.isPending) return;
        onOpenChange(open);
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Hapus permanen {tenant?.name}?</DialogTitle>
          <DialogDescription>
            Semua data tim ini dihapus. Customer, sales, sertifikasi, saran, dan
            personnel tidak ikut terhapus.
          </DialogDescription>
        </DialogHeader>
        {preview.isPending ? (
          <LoadingBlock label="Memuat dampak penghapusan tim…">
            <Skeleton className="h-40" />
          </LoadingBlock>
        ) : preview.isError ? (
          <QueryError
            error={preview.error}
            onRetry={() => void preview.refetch()}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <SettingsTable
              rows={DELETE_COUNT_LABELS.filter(
                ({ key }) => preview.data.counts[key] !== undefined,
              )}
              noun="jenis data"
            >
              {(visibleRows) => (
                <Table className="table-fixed">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data Terdampak</TableHead>
                      <TableHead className="w-24 text-right">Jumlah</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleRows.map(({ key, label }) => (
                      <TableRow key={key}>
                        <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                          {label}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {numberFormat.format(preview.data.counts[key] ?? 0)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </SettingsTable>
            <Alert>
              <AlertDescription>{preview.data.retention_note}</AlertDescription>
            </Alert>
            <FormField
              id="tenant-delete-name"
              label={
                <span>
                  Ketik ulang nama tim <span className="font-mono">{name}</span>
                </span>
              }
              error={
                typed !== "" && !nameMatches
                  ? "Nama belum sama persis."
                  : undefined
              }
            >
              <Input
                id="tenant-delete-name"
                value={typed}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setTyped(event.target.value)}
              />
            </FormField>
            <div className="flex items-start gap-2">
              <Checkbox
                id="tenant-delete-understood"
                checked={understood}
                onCheckedChange={(checked) => setUnderstood(checked === true)}
              />
              <Label
                htmlFor="tenant-delete-understood"
                className="font-normal leading-snug"
              >
                Saya mengerti data ini tidak bisa dipulihkan dari dashboard
              </Label>
            </div>
          </div>
        )}
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
            >
              Batal
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={!canDelete}
            onClick={() => {
              if (tenant) {
                mutation.mutate({ id: tenant.id, confirm_name: typed });
              }
            }}
          >
            {mutation.isPending ? "Menghapus…" : "Hapus permanen"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
