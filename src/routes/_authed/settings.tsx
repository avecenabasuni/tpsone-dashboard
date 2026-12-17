import {
  createFileRoute,
  Link,
  Outlet,
  useChildMatches,
} from "@tanstack/react-router";
import { Users } from "lucide-react";
import { z } from "zod";
import { AiSettings } from "@/components/ai-settings";
import { CustomerSalesMaster } from "@/components/customer-sales-master";
import { DivisionMaster } from "@/components/division-master";
import { GoogleConnectionCard } from "@/components/google-connection-card";
import { PageHeader } from "@/components/page-header";
import { ProductMaster } from "@/components/product-master";
import { TargetSettings } from "@/components/target-settings";
import { ThresholdSettings } from "@/components/threshold-settings";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
  "products",
  "divisions",
  "customers",
  "sales",
  "thresholds",
  "targets",
  "ai",
  "google",
] as const;
type SettingsTab = (typeof TABS)[number];

const TAB_LABELS: Record<SettingsTab, string> = {
  products: "Produk",
  divisions: "Divisi",
  customers: "Customer",
  sales: "Sales",
  thresholds: "Ambang",
  targets: "Target",
  ai: "AI",
  google: "Google Workspace",
};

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
  const childMatches = useChildMatches();
  const { permissions } = me;

  // `settings.tenants*` adalah route anak (Settings > Tim) dengan halaman
  // sendiri, jadi tab Master Data tidak ditampilkan.
  if (childMatches.length > 0) {
    return <Outlet />;
  }

  if (!permissions.manageProducts && !permissions.manageSettings) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader eyebrow="Administrasi" title="Settings" />
        <p className="text-muted-foreground text-sm">
          Anda tidak memiliki akses ke halaman ini.
        </p>
      </div>
    );
  }

  // Tab mengikuti flag izin dari `/api/me`. Server tetap menegakkan aturan.
  const available = TABS.filter((key) => {
    switch (key) {
      case "products":
        return permissions.manageProducts;
      case "divisions":
        return permissions.manageDivisions;
      case "targets":
      case "thresholds":
      case "ai":
        return permissions.manageSettings;
      case "google":
        return true;
      default:
        return permissions.mergeMasterData;
    }
  });
  const active = tab && available.includes(tab) ? tab : available[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Administrasi"
        title="Settings"
        description="Master Data: produk, divisi sales, customer, dan sales."
        actions={
          permissions.manageTenants ? (
            <Button asChild variant="outline">
              <Link to="/settings/tenants">
                <Users />
                Settings &gt; Tim
              </Link>
            </Button>
          ) : null
        }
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
          {/* Satu baris yang bisa digeser di layar kecil, bukan pecah ke baris baru. */}
          <TabsList className="max-w-full justify-start overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {available.map((key) => (
              <TabsTrigger key={key} value={key} className="flex-none">
                {TAB_LABELS[key]}
              </TabsTrigger>
            ))}
          </TabsList>
          {available.includes("products") ? (
            <TabsContent value="products" className="pt-2">
              <ProductMaster />
            </TabsContent>
          ) : null}
          {available.includes("divisions") ? (
            <TabsContent value="divisions" className="pt-2">
              <DivisionMaster />
            </TabsContent>
          ) : null}
          {available.includes("customers") ? (
            <TabsContent value="customers" className="pt-2">
              <CustomerSalesMaster kind="customer" />
            </TabsContent>
          ) : null}
          {available.includes("sales") ? (
            <TabsContent value="sales" className="pt-2">
              <CustomerSalesMaster kind="sales" />
            </TabsContent>
          ) : null}
          {available.includes("thresholds") ? (
            <TabsContent value="thresholds" className="pt-2">
              <ThresholdSettings />
            </TabsContent>
          ) : null}
          {available.includes("targets") ? (
            <TabsContent value="targets" className="pt-2">
              <TargetSettings />
            </TabsContent>
          ) : null}
          {available.includes("ai") ? (
            <TabsContent value="ai" className="pt-2">
              <AiSettings />
            </TabsContent>
          ) : null}
          <TabsContent value="google" className="pt-2">
            <GoogleConnectionCard />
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
