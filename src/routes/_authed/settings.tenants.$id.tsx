// Anggota satu Tenant (Admin_Global): anggota aktif dan nonaktif, tambah
// anggota, Admin Tim, nonaktifkan, aktifkan kembali, dan wizard pindah tim.
// Server tetap menegakkan izin dan semua aturan keanggotaan.
import { ROLE_LABELS } from "@shared/org";
import { STAFF_PRODUCT_MESSAGE } from "@shared/schemas/personnel";
import type { PersonnelView, TeamView, TenantMemberView } from "@shared/types";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  ChevronsUpDown,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CopyContact } from "@/components/copy-contact";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { IconAction } from "@/components/icon-action";
import { ProfileName } from "@/components/member-profile";
import { ProductBadge } from "@/components/product-badge";
import { ProductChecklist } from "@/components/product-checklist";
import { QueryError } from "@/components/query-error";
import { SaveLabel } from "@/components/save-label";
import { SettingsTable } from "@/components/settings-table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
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
import {
  allPersonnelQueryOptions,
  tenantMembersQueryOptions,
  tenantProductsQueryOptions,
  tenantsQueryOptions,
  useRefreshTenants,
} from "@/lib/tenants";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/settings/tenants/$id")({
  beforeLoad: ({ context, preload }) => {
    if (!context.me.permissions.manageTenants) {
      if (!preload)
        toast.error("Bagian ini tidak tersedia untuk akun atau tim Anda.");
      throw redirect({ to: "/", replace: true });
    }
  },
  component: TenantMembersPage,
});

function addMember(
  tenantId: string,
  input: {
    personnel_id: string;
    product_ids: string[];
    is_tenant_admin?: boolean;
  },
) {
  return unwrap(
    api.api.tenants[":id"].members.$post({
      param: { id: tenantId },
      json: input,
    }),
  );
}

function updateMember(
  tenantId: string,
  personnelId: string,
  patch: {
    active?: boolean;
    is_tenant_admin?: boolean;
    product_ids?: string[];
  },
) {
  return unwrap(
    api.api.tenants[":id"].members[":personnelId"].$patch({
      param: { id: tenantId, personnelId },
      json: patch,
    }),
  );
}

function TenantMembersPage() {
  const { id } = Route.useParams();
  const refresh = useRefreshTenants();
  const tenants = useQuery(tenantsQueryOptions);
  const members = useQuery(tenantMembersQueryOptions(id));
  const tenant = tenants.data?.find((t) => t.id === id) ?? null;
  const archived = tenant?.status === "archived";

  const [adding, setAdding] = useState(false);
  const [deactivating, setDeactivating] = useState<TenantMemberView | null>(
    null,
  );
  const [reactivating, setReactivating] = useState<TenantMemberView | null>(
    null,
  );
  const [moving, setMoving] = useState<TenantMemberView | null>(null);
  const [changingAdmin, setChangingAdmin] = useState<TenantMemberView | null>(
    null,
  );

  const adminMutation = useMutation({
    mutationFn: (member: TenantMemberView) =>
      updateMember(id, member.personnel.id, {
        is_tenant_admin: !member.is_tenant_admin,
      }),
    onSuccess: async (updated) => {
      setChangingAdmin(null);
      toast.success(
        updated.is_tenant_admin
          ? `${updated.personnel.full_name} menjadi Admin Tim.`
          : `Peran Admin Tim ${updated.personnel.full_name} dicabut.`,
      );
      await refresh();
    },
    onError: toastApiError,
  });

  const deactivateMutation = useMutation({
    mutationFn: (member: TenantMemberView) =>
      updateMember(id, member.personnel.id, { active: false }),
    onSuccess: async (updated) => {
      toast.success(
        `Keanggotaan ${updated.personnel.full_name} dinonaktifkan.`,
      );
      setDeactivating(null);
      await refresh();
    },
    onError: (error) => {
      // 409 berisi jumlah project open dari server, ditampilkan apa adanya.
      toastApiError(error);
      setDeactivating(null);
    },
  });

  const activeMembers = (members.data ?? []).filter((m) => m.active);
  const inactiveMembers = (members.data ?? []).filter((m) => !m.active);
  const otherActiveTenants = (tenants.data ?? []).filter(
    (t) => t.status === "active" && t.id !== id,
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div>
        <Button asChild variant="link" className="h-auto p-0 has-[>svg]:px-0">
          <Link to="/settings/tenants">
            <ArrowLeft />
            <span className="sm:hidden">Tim</span>
            <span className="hidden sm:inline">Tim dan Anggota</span>
          </Link>
        </Button>
      </div>
      <Card className="@container w-full min-w-0 px-(--panel-space)">
        <div className="flex flex-col gap-3 @lg:flex-row @lg:items-center @lg:justify-between">
          <h2 className="min-w-0 text-lg font-semibold [overflow-wrap:anywhere]">
            {tenant ? `Anggota ${tenant.name}` : "Anggota Tim"}
          </h2>
          {!archived && (
            <Button
              className="w-full @lg:w-52"
              disabled={!tenant}
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden /> Tambah anggota
            </Button>
          )}
        </div>
        {archived ? (
          <Alert>
            <AlertDescription>
              Tim ini diarsip. Aktifkan kembali tim di Tim dan Anggota untuk
              menambah, mengaktifkan kembali, atau memindahkan anggota.
            </AlertDescription>
          </Alert>
        ) : null}

        {members.isPending || tenants.isPending ? (
          <LoadingBlock label="Memuat anggota tim…">
            <Skeleton className="h-40" />
          </LoadingBlock>
        ) : members.isError ? (
          <QueryError
            error={members.error}
            onRetry={() => void members.refetch()}
          />
        ) : (
          <>
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold text-base">Anggota Aktif</h2>
              {activeMembers.length === 0 ? (
                <EmptyState
                  title="Belum ada anggota aktif."
                  description="Tambahkan anggota untuk memberi akses ke tim ini."
                />
              ) : (
                <SettingsTable
                  rows={activeMembers}
                  noun="anggota aktif"
                  key={id}
                >
                  {(visibleRows) => (
                    <Table className="max-lg:table-fixed">
                      <TableHeader className="hidden lg:table-header-group">
                        <TableRow>
                          <TableHead>Nama</TableHead>
                          <TableHead className="hidden lg:table-cell">
                            Peran
                          </TableHead>
                          <TableHead className="hidden lg:table-cell">
                            Produk
                          </TableHead>
                          <TableHead className="hidden lg:table-cell">
                            Admin Tim
                          </TableHead>
                          <TableHead className="w-16">
                            <span className="sr-only">Aksi</span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleRows.map((member) => (
                          <TableRow key={member.personnel.id}>
                            <TableCell className="whitespace-normal">
                              <MemberName member={member} />
                              <Disclosure
                                className="mt-1 text-sm lg:hidden [&>summary]:text-primary"
                                label={
                                  <span className="flex flex-wrap gap-x-2 text-xs">
                                    <span>
                                      {ROLE_LABELS[member.personnel.role]}
                                    </span>
                                    {member.is_tenant_admin && (
                                      <span>Admin Tim</span>
                                    )}
                                    <span className="whitespace-nowrap">
                                      {member.products.length} produk
                                    </span>
                                  </span>
                                }
                              >
                                <div className="mt-2 flex flex-col gap-2">
                                  <MemberProducts member={member} />
                                  <label
                                    htmlFor={`mobile-admin-${member.personnel.id}`}
                                    className="flex min-h-11 items-center gap-2"
                                  >
                                    <Switch
                                      id={`mobile-admin-${member.personnel.id}`}
                                      checked={member.is_tenant_admin}
                                      disabled={adminMutation.isPending}
                                      onCheckedChange={() =>
                                        setChangingAdmin(member)
                                      }
                                      aria-label={`Admin Tim ${member.personnel.full_name}`}
                                    />
                                    Admin Tim
                                  </label>
                                </div>
                              </Disclosure>
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              {ROLE_LABELS[member.personnel.role]}
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              <MemberProducts member={member} />
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              <Switch
                                checked={member.is_tenant_admin}
                                disabled={adminMutation.isPending}
                                onCheckedChange={() => setChangingAdmin(member)}
                                aria-label={`Admin Tim ${member.personnel.full_name}`}
                              />
                            </TableCell>
                            <TableCell className="max-lg:w-16 max-lg:align-top">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <IconAction
                                    variant="ghost"
                                    label={`Aksi untuk ${member.personnel.full_name}`}
                                  >
                                    <MoreHorizontal />
                                  </IconAction>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {archived ? null : (
                                    <>
                                      <DropdownMenuItem
                                        disabled={
                                          otherActiveTenants.length === 0
                                        }
                                        onSelect={() => setMoving(member)}
                                      >
                                        Pindahkan ke tim lain
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                    </>
                                  )}
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onSelect={() => setDeactivating(member)}
                                  >
                                    Nonaktifkan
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
            </section>

            <section className="flex flex-col gap-3">
              <h2 className="font-semibold text-base">Anggota Nonaktif</h2>
              {inactiveMembers.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Tidak ada anggota nonaktif.
                </p>
              ) : (
                <SettingsTable
                  rows={inactiveMembers}
                  noun="anggota nonaktif"
                  key={id}
                >
                  {(visibleRows) => (
                    <Table className="max-lg:table-fixed">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nama</TableHead>
                          <TableHead className="hidden lg:table-cell">
                            Peran
                          </TableHead>
                          <TableHead className="hidden lg:table-cell">
                            Status Akun
                          </TableHead>
                          <TableHead className="w-28 lg:w-40">
                            <span className="sr-only">Aksi</span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleRows.map((member) => (
                          <TableRow key={member.personnel.id}>
                            <TableCell>
                              <MemberName member={member} />
                              <p className="mt-1 whitespace-normal text-muted-foreground text-xs lg:hidden">
                                {ROLE_LABELS[member.personnel.role]}, akun{" "}
                                {member.personnel.active ? "aktif" : "nonaktif"}
                              </p>
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              {ROLE_LABELS[member.personnel.role]}
                            </TableCell>
                            <TableCell className="hidden lg:table-cell">
                              {member.personnel.active ? (
                                <Badge variant="secondary">Akun Aktif</Badge>
                              ) : (
                                <Badge variant="outline">Akun Nonaktif</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {archived || !member.personnel.active ? null : (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="max-lg:h-auto max-lg:w-full max-lg:whitespace-normal max-lg:px-2 max-lg:py-1"
                                  onClick={() => setReactivating(member)}
                                >
                                  Aktifkan kembali
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </SettingsTable>
              )}
            </section>
          </>
        )}

        {tenant && !archived ? (
          <>
            <AddMemberDialog
              open={adding}
              onOpenChange={setAdding}
              tenant={tenant}
              activeMemberIds={
                new Set(activeMembers.map((m) => m.personnel.id))
              }
            />
            <ReactivateMemberDialog
              member={reactivating}
              tenant={tenant}
              onOpenChange={(open) => {
                if (!open) setReactivating(null);
              }}
            />
            <MoveWizard
              member={moving}
              from={tenant}
              targets={otherActiveTenants}
              onOpenChange={(open) => {
                if (!open) setMoving(null);
              }}
            />
          </>
        ) : null}
      </Card>
      <ConfirmDialog
        open={changingAdmin !== null}
        onOpenChange={(next) => {
          if (!next) setChangingAdmin(null);
        }}
        title={
          changingAdmin?.is_tenant_admin
            ? "Cabut peran Admin Tim?"
            : "Berikan peran Admin Tim?"
        }
        description={`${changingAdmin?.personnel.full_name ?? ""} ${changingAdmin?.is_tenant_admin ? "akan kehilangan" : "akan memperoleh"} hak Admin Tim di ${tenant?.name ?? "tim ini"}.`}
        confirmLabel={
          changingAdmin?.is_tenant_admin ? "Cabut peran" : "Berikan peran"
        }
        destructive={changingAdmin?.is_tenant_admin}
        pending={adminMutation.isPending}
        onConfirm={() => {
          if (changingAdmin) adminMutation.mutate(changingAdmin);
        }}
      />
      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        title={`Nonaktifkan ${deactivating?.personnel.full_name ?? ""} di ${tenant?.name ?? "tim ini"}?`}
        description="Peran Admin Tim dicabut dan semua produknya di tim ini dilepas. Project, stage, dan aktivitas tidak berubah. Staff yang masih punya project open di tim ini ditolak sampai project-nya dialihkan."
        confirmLabel="Nonaktifkan"
        destructive
        pending={deactivateMutation.isPending}
        onConfirm={() => {
          if (deactivating) deactivateMutation.mutate(deactivating);
        }}
      />
    </div>
  );
}

function MemberName({ member }: { member: TenantMemberView }) {
  return (
    <div className="flex min-w-0 flex-col items-start whitespace-normal [overflow-wrap:anywhere]">
      <ProfileName
        person={{
          id: member.personnel.id,
          full_name: member.personnel.full_name,
        }}
      >
        <span className="font-semibold text-link">
          {member.personnel.full_name}
        </span>
      </ProfileName>
      {member.personnel.email && (
        <CopyContact compact kind="email" value={member.personnel.email} />
      )}
    </div>
  );
}

function MemberProducts({ member }: { member: TenantMemberView }) {
  if (member.products.length === 0) {
    return <span className="text-muted-foreground text-xs">Tanpa produk</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {member.products.map((product) => (
        <ProductBadge
          key={product.id}
          name={product.name}
          color={product.color}
          active={product.active}
        />
      ))}
    </div>
  );
}

/** Combobox personnel dengan pencarian lokal (daftar sudah dimuat penuh). */
function PersonnelCombobox({
  id,
  options,
  value,
  onChange,
  invalid,
}: {
  id: string;
  options: PersonnelView[];
  value: PersonnelView | null;
  onChange: (person: PersonnelView) => void;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          className="w-full justify-between border-input font-normal hover:border-input"
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value ? value.full_name : "Pilih anggota"}
          </span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Pilih anggota"
        className="w-(--radix-popover-trigger-width) min-w-[min(18rem,calc(100vw-1rem))] p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder="Cari nama atau email" />
          <CommandList>
            <CommandEmpty>
              Tidak ada anggota yang cocok. Coba nama atau email lain.
            </CommandEmpty>
            {options.map((person) => (
              <CommandItem
                key={person.id}
                value={person.id}
                keywords={[person.full_name, person.short_name, person.email]}
                onSelect={() => {
                  onChange(person);
                  setOpen(false);
                }}
              >
                <Check
                  className={cn(
                    value?.id === person.id ? "opacity-100" : "opacity-0",
                  )}
                />
                <span className="truncate">{person.full_name}</span>
                <span className="ml-auto text-muted-foreground text-xs">
                  {ROLE_LABELS[person.role]}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Daftar centang produk aktif satu Tenant, dengan status muat. */
function TenantProductPicker({
  tenantId,
  idPrefix,
  value,
  onChange,
}: {
  tenantId: string;
  idPrefix: string;
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const products = useQuery(tenantProductsQueryOptions(tenantId));
  if (products.isPending)
    return (
      <LoadingBlock label="Memuat produk…">
        <Skeleton className="h-16" />
      </LoadingBlock>
    );
  if (products.isError) {
    return (
      <QueryError
        error={products.error}
        onRetry={() => void products.refetch()}
      />
    );
  }
  return (
    <ProductChecklist
      idPrefix={idPrefix}
      products={products.data}
      value={value}
      onChange={onChange}
    />
  );
}

/** Tambah anggota: personnel + produk Tenant ini (wajib untuk staff). */
function AddMemberDialog({
  open,
  onOpenChange,
  tenant,
  activeMemberIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenant: TeamView;
  activeMemberIds: ReadonlySet<string>;
}) {
  const refresh = useRefreshTenants();
  const personnel = useQuery({ ...allPersonnelQueryOptions, enabled: open });
  const [person, setPerson] = useState<PersonnelView | null>(null);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const mutation = useMutation({
    mutationFn: () => {
      if (!person) throw new Error("Pilih anggota terlebih dahulu.");
      return addMember(tenant.id, {
        personnel_id: person.id,
        product_ids: productIds,
        is_tenant_admin: isAdmin,
      });
    },
    onSuccess: async (member) => {
      toast.success(
        `${member.personnel.full_name} ditambahkan ke ${tenant.name}.`,
      );
      onOpenChange(false);
      await refresh();
    },
  });

  useEffect(() => {
    if (open) {
      setPerson(null);
      setProductIds([]);
      setIsAdmin(false);
      mutation.reset();
    }
  }, [open, mutation.reset]);

  const options = (personnel.data ?? []).filter(
    (p) => p.active && !activeMemberIds.has(p.id),
  );
  const staffWithoutProduct =
    person?.role === "staff" && productIds.length === 0;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={person !== null || productIds.length > 0}
      pending={mutation.isPending}
      className="sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>Tambah anggota {tenant.name}</DialogTitle>
        <DialogDescription>
          Staff wajib memegang minimal 1 produk tim ini. Manager boleh tanpa
          produk.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <FormField id="tm-add-person" label="Anggota">
          {personnel.isPending ? (
            <Skeleton className="h-9" />
          ) : personnel.isError ? (
            <QueryError
              error={personnel.error}
              onRetry={() => void personnel.refetch()}
            />
          ) : (
            <PersonnelCombobox
              id="tm-add-person"
              options={options}
              value={person}
              onChange={(next) => {
                setPerson(next);
                mutation.reset();
              }}
            />
          )}
        </FormField>
        <FormField
          label={
            person?.role === "manager"
              ? "Produk (opsional)"
              : "Produk yang Dipegang"
          }
          error={staffWithoutProduct ? STAFF_PRODUCT_MESSAGE : undefined}
        >
          <TenantProductPicker
            tenantId={tenant.id}
            idPrefix="tm-add-product"
            value={productIds}
            onChange={setProductIds}
          />
        </FormField>
        <div className="flex items-center gap-2">
          <Checkbox
            id="tm-add-admin"
            checked={isAdmin}
            onCheckedChange={(checked) => setIsAdmin(checked === true)}
          />
          <Label htmlFor="tm-add-admin" className="font-normal">
            Admin Tim
          </Label>
        </div>
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          aria-busy={mutation.isPending}
          disabled={!person || staffWithoutProduct || mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          <SaveLabel
            pending={mutation.isPending}
            saved={false}
            label="Tambah"
          />
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

/** Aktifkan kembali keanggotaan nonaktif, dengan produk Tenant ini. */
function ReactivateMemberDialog({
  member,
  tenant,
  onOpenChange,
}: {
  member: TenantMemberView | null;
  tenant: TeamView;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefreshTenants();
  const [productIds, setProductIds] = useState<string[]>([]);

  const mutation = useMutation({
    mutationFn: (personnelId: string) =>
      updateMember(tenant.id, personnelId, {
        active: true,
        product_ids: productIds,
      }),
    onSuccess: async (updated) => {
      toast.success(
        `Keanggotaan ${updated.personnel.full_name} aktif kembali.`,
      );
      onOpenChange(false);
      await refresh();
    },
  });

  useEffect(() => {
    if (member) {
      setProductIds([]);
      mutation.reset();
    }
  }, [member, mutation.reset]);

  const staffWithoutProduct =
    member?.personnel.role === "staff" && productIds.length === 0;

  return (
    <FormDialog
      open={member !== null}
      onOpenChange={onOpenChange}
      dirty={productIds.length > 0}
      pending={mutation.isPending}
    >
      <DialogHeader>
        <DialogTitle>
          Aktifkan kembali {member?.personnel.full_name} di {tenant.name}
        </DialogTitle>
        <DialogDescription>
          {member?.personnel.role === "staff"
            ? STAFF_PRODUCT_MESSAGE
            : "Manager boleh tanpa produk."}
        </DialogDescription>
      </DialogHeader>
      <FormField
        label="Produk yang Dipegang"
        error={staffWithoutProduct ? STAFF_PRODUCT_MESSAGE : undefined}
      >
        <TenantProductPicker
          tenantId={tenant.id}
          idPrefix="tm-reactivate-product"
          value={productIds}
          onChange={setProductIds}
        />
      </FormField>
      {mutation.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
        </Alert>
      ) : null}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          aria-busy={mutation.isPending}
          disabled={!member || staffWithoutProduct || mutation.isPending}
          onClick={() => {
            if (member) mutation.mutate(member.personnel.id);
          }}
        >
          <SaveLabel
            pending={mutation.isPending}
            saved={false}
            label="Aktifkan kembali"
          />
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

type StepState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done" }
  | { status: "failed"; message: string }
  | { status: "skipped" };

function StepLine({ label, state }: { label: string; state: StepState }) {
  const text =
    state.status === "idle"
      ? "Belum dijalankan"
      : state.status === "running"
        ? "Sedang berjalan…"
        : state.status === "done"
          ? "Berhasil"
          : state.status === "skipped"
            ? "Tidak dijalankan"
            : "Gagal";
  return (
    <li className="flex min-w-0 flex-col gap-1 py-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm [overflow-wrap:anywhere]">{label}</span>
        <Badge
          variant={
            state.status === "failed"
              ? "destructive"
              : state.status === "done"
                ? "secondary"
                : "outline"
          }
        >
          {text}
        </Badge>
      </div>
      {state.status === "failed" ? (
        <p className="text-destructive text-xs" role="alert">
          {state.message}
        </p>
      ) : null}
    </li>
  );
}

/**
 * Wizard "Pindahkan ke tim lain" (Req 15.1): langkah 1 menonaktifkan
 * keanggotaan di Tenant lama, langkah 2 menambah keanggotaan di Tenant baru.
 * Langkah 2 hanya dijalankan jika langkah 1 berhasil. Jika langkah 2 gagal,
 * keanggotaan lama sudah nonaktif dan langkah 2 bisa diulang.
 */
function MoveWizard({
  member,
  from,
  targets,
  onOpenChange,
}: {
  member: TenantMemberView | null;
  from: TeamView;
  targets: TeamView[];
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefreshTenants();
  const [targetId, setTargetId] = useState<string | null>(null);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [step1, setStep1] = useState<StepState>({ status: "idle" });
  const [step2, setStep2] = useState<StepState>({ status: "idle" });

  useEffect(() => {
    if (member) {
      setTargetId(null);
      setProductIds([]);
      setStep1({ status: "idle" });
      setStep2({ status: "idle" });
    }
  }, [member]);

  const target = targets.find((t) => t.id === targetId) ?? null;
  const running = step1.status === "running" || step2.status === "running";
  const started = step1.status !== "idle";
  const finished = step2.status === "done";
  const staffWithoutProduct =
    member?.personnel.role === "staff" && productIds.length === 0;

  async function runStep2(personnelId: string, toId: string) {
    setStep2({ status: "running" });
    try {
      await addMember(toId, {
        personnel_id: personnelId,
        product_ids: productIds,
      });
      setStep2({ status: "done" });
      toast.success("Pindah tim selesai.");
    } catch (error) {
      setStep2({ status: "failed", message: errorMessage(error) });
    }
  }

  async function run() {
    if (!member || !target) return;
    const personnelId = member.personnel.id;
    if (step1.status !== "done") {
      setStep1({ status: "running" });
      setStep2({ status: "idle" });
      try {
        await updateMember(from.id, personnelId, { active: false });
        setStep1({ status: "done" });
      } catch (error) {
        setStep1({ status: "failed", message: errorMessage(error) });
        setStep2({ status: "skipped" });
        return;
      }
    }
    await runStep2(personnelId, target.id);
    await refresh();
  }

  return (
    <Dialog
      open={member !== null}
      onOpenChange={(open) => {
        if (!open && running) return;
        if (!open && started) void refresh();
        onOpenChange(open);
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            Pindahkan {member?.personnel.full_name} ke tim lain
          </DialogTitle>
          <DialogDescription>
            RADAR akan menonaktifkan keanggotaan di {from.name}, lalu
            menambahkan anggota ke tim tujuan. Project lama tetap di {from.name}
            .
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <FormField id="tm-move-target" label="Tim Tujuan">
            <Select
              value={targetId ?? undefined}
              disabled={step1.status === "done" || running}
              onValueChange={(next) => {
                setTargetId(next);
                setProductIds([]);
              }}
            >
              <SelectTrigger id="tm-move-target" className="w-full">
                <SelectValue placeholder="Pilih tim tujuan" />
              </SelectTrigger>
              <SelectContent>
                {targets.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          {target ? (
            <FormField
              label={`Produk di ${target.name}`}
              error={staffWithoutProduct ? STAFF_PRODUCT_MESSAGE : undefined}
            >
              <TenantProductPicker
                tenantId={target.id}
                idPrefix="tm-move-product"
                value={productIds}
                onChange={setProductIds}
              />
            </FormField>
          ) : null}
          <ol className="flex flex-col gap-2">
            <StepLine
              label={`Langkah 1: nonaktifkan keanggotaan di ${from.name}`}
              state={step1}
            />
            <StepLine
              label={`Langkah 2: tambahkan ke ${target?.name ?? "tim tujuan"}`}
              state={step2}
            />
          </ol>
          {step1.status === "done" && step2.status === "failed" ? (
            <Alert variant="destructive">
              <AlertDescription>
                Langkah 1 sudah terjadi: keanggotaan di {from.name} sudah
                nonaktif dan produknya di tim itu dilepas. Anggota ini belum
                punya keanggotaan aktif di tim tujuan. Perbaiki lalu ulangi
                langkah 2.
              </AlertDescription>
            </Alert>
          ) : null}
        </div>
        <DialogFooter>
          {finished ? (
            <Button onClick={() => onOpenChange(false)}>Selesai</Button>
          ) : (
            <>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={running}>
                  {started ? "Tutup" : "Batal"}
                </Button>
              </DialogClose>
              <Button
                disabled={
                  !target ||
                  staffWithoutProduct ||
                  running ||
                  step1.status === "failed"
                }
                aria-busy={running}
                onClick={() => void run()}
              >
                {running
                  ? "Memproses…"
                  : step1.status === "done"
                    ? "Ulangi langkah 2"
                    : "Pindahkan"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
