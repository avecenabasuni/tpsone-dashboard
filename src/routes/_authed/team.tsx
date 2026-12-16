import type { PersonnelView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { MoreHorizontal, Plus } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { OrgChart } from "@/components/org-chart";
import { PageHeader } from "@/components/page-header";
import {
  PersonnelCreateDialog,
  PersonnelEditDialog,
  PersonnelProductsDialog,
} from "@/components/personnel-dialogs";
import { ProductBadge } from "@/components/product-badge";
import { QueryError } from "@/components/query-error";
import { SegmentedControl } from "@/components/segmented-control";
import { roleLabel } from "@/components/topbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { personnelQueryOptions, productsQueryOptions } from "@/lib/master-data";
import { queryKeys } from "@/lib/query-keys";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";

const searchSchema = z.object({
  inactive: z.boolean().optional().catch(undefined),
  view: z.enum(["cards", "org"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/team")({
  validateSearch: searchSchema,
  component: TeamPage,
});

function TeamPage() {
  const { me } = Route.useRouteContext();
  const { inactive, view = "cards" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  const { permissions } = me;
  const canManageUsers = permissions.manageUsers;
  const canManageProducts = permissions.manageProducts;
  const includeInactive = canManageUsers && inactive === true;

  const personnelQuery = useQuery(personnelQueryOptions(includeInactive));
  // Semua produk (termasuk nonaktif) hanya dibutuhkan untuk dialog aksi.
  const productsQuery = useQuery({
    ...productsQueryOptions(false),
    enabled: canManageUsers || canManageProducts,
  });
  const allProducts = productsQuery.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<PersonnelView | null>(null);
  const [assigning, setAssigning] = useState<PersonnelView | null>(null);
  const [toggling, setToggling] = useState<PersonnelView | null>(null);

  const toggleMutation = useMutation({
    mutationFn: (person: PersonnelView) =>
      unwrap(
        api.api.personnel[":id"].$patch({
          param: { id: person.id },
          json: { active: !person.active },
        }),
      ),
    onSuccess: async (updated) => {
      toast.success(
        updated.active
          ? `${updated.full_name} diaktifkan.`
          : `${updated.full_name} dinonaktifkan.`,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.personnel.all,
      });
      setToggling(null);
    },
    onError: (error) => {
      toastApiError(error);
      setToggling(null);
    },
  });

  const hasActions = canManageUsers || canManageProducts;
  const multiTenant = useMultiTenant();

  // Tenant tempat personnel Anggota aktif dan actor boleh mengatur produk.
  const manageableTenantIds = new Set(
    me.tenants.access.filter((t) => t.manage_products).map((t) => t.id),
  );
  const productTenantsOf = (person: PersonnelView | null) =>
    (person?.memberships ?? [])
      .filter(
        (m) =>
          m.active &&
          manageableTenantIds.has(m.tenant.id) &&
          selected.includes(m.tenant.id),
      )
      .map((m) => m.tenant);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Organisasi"
        title="Tim"
        description="Anggota tim TPS beserta jabatan dan produk yang dipegang."
        actions={
          canManageUsers ? (
            <>
              <div className="flex items-center gap-2">
                <Switch
                  id="show-inactive"
                  checked={includeInactive}
                  onCheckedChange={(checked) =>
                    void navigate({
                      search: (prev) => ({
                        ...prev,
                        inactive: checked ? true : undefined,
                      }),
                      replace: true,
                    })
                  }
                />
                <Label htmlFor="show-inactive" className="font-normal">
                  Tampilkan nonaktif
                </Label>
              </div>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus />
                Tambah personnel
              </Button>
            </>
          ) : null
        }
      />

      <SegmentedControl
        label="Tampilan tim"
        value={view}
        onChange={(next) =>
          void navigate({
            search: (prev) => ({
              ...prev,
              view: next === "cards" ? undefined : next,
            }),
            replace: true,
          })
        }
        options={[
          { value: "cards", label: "Kartu" },
          { value: "org", label: "Struktur" },
        ]}
      />

      {personnelQuery.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : personnelQuery.isError ? (
        <QueryError
          error={personnelQuery.error}
          onRetry={() => void personnelQuery.refetch()}
        />
      ) : personnelQuery.data.length === 0 ? (
        <EmptyState
          title="Belum ada personnel."
          description="Admin bisa menambahkan personnel lewat tombol tambah di halaman ini."
        />
      ) : view === "org" ? (
        <OrgChart people={personnelQuery.data} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {personnelQuery.data.map((person) => (
            <Card
              key={person.id}
              className={person.active ? undefined : "opacity-70"}
            >
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <CardTitle className="truncate">{person.full_name}</CardTitle>
                  <CardDescription className="truncate">
                    {person.title ?? "—"} · {person.email}
                  </CardDescription>
                </div>
                {hasActions ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Aksi untuk ${person.full_name}`}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canManageUsers ? (
                        <DropdownMenuItem onSelect={() => setEditing(person)}>
                          Edit profil
                        </DropdownMenuItem>
                      ) : null}
                      {canManageProducts &&
                      productTenantsOf(person).length > 0 ? (
                        <DropdownMenuItem onSelect={() => setAssigning(person)}>
                          Atur produk
                        </DropdownMenuItem>
                      ) : null}
                      {canManageUsers ? (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant={person.active ? "destructive" : "default"}
                            onSelect={() => setToggling(person)}
                          >
                            {person.active ? "Nonaktifkan" : "Aktifkan"}
                          </DropdownMenuItem>
                        </>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary">{roleLabel(person.role)}</Badge>
                  {person.active ? null : (
                    <Badge variant="outline">Nonaktif</Badge>
                  )}
                  {person.linked ? null : (
                    <Badge variant="outline" className="font-normal">
                      Belum pernah login
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {person.memberships
                    .filter((m) => m.active)
                    .map((m) => (
                      <span
                        key={m.tenant.id}
                        className="flex items-center gap-1"
                      >
                        {multiTenant ? (
                          <Badge variant="outline" className="font-normal">
                            {m.tenant.name}
                          </Badge>
                        ) : null}
                        {m.is_tenant_admin ? (
                          <Badge variant="secondary">Admin Tim</Badge>
                        ) : null}
                      </span>
                    ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {person.products.length === 0 ? (
                    <span className="text-muted-foreground text-xs">
                      Belum memegang produk
                    </span>
                  ) : (
                    person.products.map((product) => (
                      <ProductBadge
                        key={product.id}
                        name={product.name}
                        color={product.color}
                        active={product.active}
                      />
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {canManageUsers ? (
        <>
          <PersonnelCreateDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            tenantOptions={me.tenants.access}
            canManageProducts={canManageProducts}
          />
          <PersonnelEditDialog
            person={editing}
            onOpenChange={(open) => {
              if (!open) setEditing(null);
            }}
          />
          <ConfirmDialog
            open={toggling !== null}
            onOpenChange={(open) => {
              if (!open) setToggling(null);
            }}
            title={
              toggling?.active
                ? `Nonaktifkan ${toggling.full_name}?`
                : `Aktifkan ${toggling?.full_name ?? ""}?`
            }
            description={
              toggling?.active
                ? "Personnel nonaktif tidak bisa login. Datanya tetap tersimpan."
                : "Personnel bisa login kembali."
            }
            confirmLabel={toggling?.active ? "Nonaktifkan" : "Aktifkan"}
            destructive={toggling?.active === true}
            pending={toggleMutation.isPending}
            onConfirm={() => {
              if (toggling) toggleMutation.mutate(toggling);
            }}
          />
        </>
      ) : null}
      {canManageProducts ? (
        <PersonnelProductsDialog
          person={assigning}
          onOpenChange={(open) => {
            if (!open) setAssigning(null);
          }}
          allProducts={allProducts}
          tenantOptions={productTenantsOf(assigning)}
          canManageProducts={canManageProducts}
        />
      ) : null}
    </div>
  );
}
