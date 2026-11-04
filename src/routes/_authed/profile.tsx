import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/page-header";
import { ProductBadge } from "@/components/product-badge";
import { roleLabel } from "@/components/topbar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { personnelQueryOptions } from "@/lib/master-data";

export const Route = createFileRoute("/_authed/profile")({
  component: ProfilePage,
});

/** Profil Saya: read-only. Perubahan profil dan produk dilakukan admin/manager. */
function ProfilePage() {
  const { me } = Route.useRouteContext();
  const { data, isPending, isError, error } = useQuery(
    personnelQueryOptions(false),
  );
  const profile = data?.find((p) => p.id === me.actor.personnelId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Profil Saya"
        description="Profil dan produk diatur oleh admin dan manager."
      />
      {isPending ? (
        <Skeleton className="h-56 max-w-xl" />
      ) : isError ? (
        <p className="text-destructive text-sm">{error.message}</p>
      ) : !profile ? (
        <p className="text-muted-foreground text-sm">Profil tidak ditemukan.</p>
      ) : (
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle>{profile.full_name}</CardTitle>
            <CardDescription>{profile.email}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-3 text-sm">
              <dt className="text-muted-foreground">Nama panggilan</dt>
              <dd>{profile.short_name}</dd>
              <dt className="text-muted-foreground">Jabatan</dt>
              <dd>{profile.title ?? "—"}</dd>
              <dt className="text-muted-foreground">Role</dt>
              <dd>{roleLabel(profile.role, profile.is_admin)}</dd>
              <dt className="text-muted-foreground">Produk</dt>
              <dd className="flex flex-wrap gap-1.5">
                {profile.products.length === 0 ? (
                  <span className="text-muted-foreground">
                    Belum memegang produk
                  </span>
                ) : (
                  profile.products.map((product) => (
                    <ProductBadge
                      key={product.id}
                      name={product.name}
                      color={product.color}
                      active={product.active}
                    />
                  ))
                )}
              </dd>
            </dl>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
