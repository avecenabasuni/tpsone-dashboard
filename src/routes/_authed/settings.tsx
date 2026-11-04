import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { DivisionMaster } from "@/components/division-master";
import { PageHeader } from "@/components/page-header";
import { ProductMaster } from "@/components/product-master";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = ["products", "divisions"] as const;
type SettingsTab = (typeof TABS)[number];

const searchSchema = z.object({
  tab: z.enum(TABS).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/settings")({
  validateSearch: searchSchema,
  component: SettingsPage,
});

function SettingsPage() {
  const { me } = Route.useRouteContext();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { permissions } = me;

  if (!permissions.manageProducts && !permissions.manageSettings) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Settings" />
        <p className="text-muted-foreground text-sm">
          Anda tidak memiliki akses ke halaman ini.
        </p>
      </div>
    );
  }

  const available: SettingsTab[] = [
    ...(permissions.manageProducts ? (["products"] as const) : []),
    ...(permissions.manageDivisions ? (["divisions"] as const) : []),
  ];
  const active = tab && available.includes(tab) ? tab : available[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Settings"
        description="Master Data: produk yang dipegang TPS dan divisi sales."
      />
      {active ? (
        <Tabs
          value={active}
          onValueChange={(value) =>
            void navigate({
              search: { tab: value as SettingsTab },
              replace: true,
            })
          }
        >
          <TabsList>
            {available.includes("products") ? (
              <TabsTrigger value="products">Produk</TabsTrigger>
            ) : null}
            {available.includes("divisions") ? (
              <TabsTrigger value="divisions">Divisi</TabsTrigger>
            ) : null}
          </TabsList>
          <TabsContent value="products" className="pt-2">
            <ProductMaster />
          </TabsContent>
          <TabsContent value="divisions" className="pt-2">
            <DivisionMaster />
          </TabsContent>
        </Tabs>
      ) : (
        <p className="text-muted-foreground text-sm">
          Pengaturan ambang dan AI ditambahkan di task berikutnya.
        </p>
      )}
    </div>
  );
}
