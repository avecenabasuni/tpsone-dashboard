import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { GoogleConnectionCard } from "@/components/google-connection-card";
import { MyProductsCard } from "@/components/my-products-card";
import { PageHeader } from "@/components/page-header";
import { ProductBadge } from "@/components/product-badge";
import { QueryError } from "@/components/query-error";
import { roleLabel } from "@/components/topbar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { googleConnectErrorMessage } from "@/lib/google";
import { personnelQueryOptions } from "@/lib/master-data";

const searchSchema = z.object({
  // Kode error dari redirect Better Auth setelah connect Google (`?error=<code>`).
  error: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/profile")({
  validateSearch: searchSchema,
  component: ProfilePage,
});

/**
 * Profil Saya. Data profil diubah admin/manager; produk yang dipegang diatur
 * sendiri di kartu "Produk yang saya pegang".
 */
function ProfilePage() {
  const { me } = Route.useRouteContext();
  const { error: connectError } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data, isPending, isError, error, refetch } = useQuery(
    personnelQueryOptions(false),
  );
  const profile = data?.find((p) => p.id === me.actor.personnelId);

  // Tampilkan hasil connect Google sekali, lalu bersihkan `?error=` dari URL.
  useEffect(() => {
    if (!connectError) return;
    toast.error(googleConnectErrorMessage(connectError));
    void navigate({ search: {}, replace: true });
  }, [connectError, navigate]);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Akun"
        title="Profil Saya"
        description="Data profil diatur admin dan manager. Produk yang Anda pegang bisa diatur sendiri."
      />
      {isPending ? (
        <Skeleton className="h-56 max-w-xl" />
      ) : isError ? (
        <QueryError error={error} onRetry={() => void refetch()} />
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
              <dd>{roleLabel(profile.role)}</dd>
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
      {profile ? <MyProductsCard me={me} profile={profile} /> : null}
      <GoogleConnectionCard />
    </div>
  );
}
