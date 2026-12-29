import type { PersonnelView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { List, MoreHorizontal, Network, Plus } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { IconAction } from "@/components/icon-action";
import { MemberProfile } from "@/components/member-profile";
import { OrgChart } from "@/components/org-chart";
import { OrgDiagram } from "@/components/org-diagram";
import { PageHeader } from "@/components/page-header";
import {
  PersonnelCreateDialog,
  PersonnelEditDialog,
  PersonnelProductsDialog,
} from "@/components/personnel-dialogs";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { personnelQueryOptions, productsQueryOptions } from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";

export const Route = createFileRoute("/_authed/team")({
  validateSearch: z.object({
    view: z.literal("diagram").optional().catch(undefined),
  }),
  component: TeamPage,
});

function TeamPage() {
  const { me } = Route.useRouteContext();
  const { view } = Route.useSearch();
  const navigate = Route.useNavigate();
  const Structure = view === "diagram" ? OrgDiagram : OrgChart;
  const queryClient = useQueryClient();
  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  const { permissions } = me;
  const canManageUsers = permissions.manageUsers;
  const canManageProducts = permissions.manageProducts;
  const personnelQuery = useQuery(personnelQueryOptions(canManageUsers));
  const members = personnelQuery.data?.filter((person) => person.active) ?? [];
  const archived = canManageUsers
    ? (personnelQuery.data?.filter((person) => !person.active) ?? [])
    : [];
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
    <div className="page-stack">
      <PageHeader
        title="Struktur Tim"
        controls={
          <>
            <ToggleGroup
              type="single"
              aria-label="Tampilan Tim"
              variant="outline"
              value={view ?? "list"}
              onValueChange={(next) => {
                if (next)
                  void navigate({
                    search: {
                      view: next === "diagram" ? "diagram" : undefined,
                    },
                  });
              }}
            >
              <ToggleGroupItem value="list">
                <List />
                Daftar
              </ToggleGroupItem>
              <ToggleGroupItem value="diagram">
                <Network />
                Diagram
              </ToggleGroupItem>
            </ToggleGroup>
            {permissions.manageTenants ? (
              <Button asChild variant="outline">
                <Link to="/settings/tenants">Kelola tim dan anggota</Link>
              </Button>
            ) : null}
          </>
        }
        actions={
          canManageUsers ? (
            <IconAction
              label="Tambah anggota tim"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-5" />
            </IconAction>
          ) : null
        }
      />

      {personnelQuery.isPending ? (
        <LoadingBlock label="Memuat struktur tim…">
          <Skeleton className="h-96 rounded-xl" />
        </LoadingBlock>
      ) : personnelQuery.isError ? (
        <QueryError
          error={personnelQuery.error}
          onRetry={() => void personnelQuery.refetch()}
        />
      ) : members.length === 0 ? (
        <EmptyState
          title="Belum ada anggota tim"
          description="Struktur tim akan muncul setelah anggota dan atasannya ditentukan."
        />
      ) : (
        <Structure
          people={members}
          renderActions={(person) => {
            const canAssign =
              canManageProducts && productTenantsOf(person).length > 0;
            const profile = canSeeDataOf(me, person.id) ? (
              <MemberProfile person={person} icon />
            ) : null;
            if (!canManageUsers && !canAssign) return profile;
            return (
              <div
                className={
                  view === "diagram"
                    ? "-mt-1 -mr-1.5 flex shrink-0 flex-col [&>button]:size-8"
                    : "flex shrink-0"
                }
              >
                {profile}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconAction
                      variant="ghost"
                      label={`Aksi untuk ${person.full_name}`}
                    >
                      <MoreHorizontal />
                    </IconAction>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {canManageUsers ? (
                      <DropdownMenuItem onSelect={() => setEditing(person)}>
                        Edit profil
                      </DropdownMenuItem>
                    ) : null}
                    {canAssign ? (
                      <DropdownMenuItem onSelect={() => setAssigning(person)}>
                        Atur produk
                      </DropdownMenuItem>
                    ) : null}
                    {canManageUsers ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => setToggling(person)}
                        >
                          Nonaktifkan
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          }}
        />
      )}

      {archived.length > 0 ? (
        <Disclosure label="Pulihkan anggota" className="text-sm">
          <ul className="mt-2 divide-y">
            {archived.map((person) => (
              <li
                key={person.id}
                className="flex items-center justify-between gap-2 py-2"
              >
                <span>{person.full_name}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setToggling(person)}
                >
                  Aktifkan
                </Button>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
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
                ? "Anggota tidak bisa masuk lagi. Datanya tetap tersimpan."
                : "Anggota bisa masuk kembali."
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
