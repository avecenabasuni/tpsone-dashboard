import {
  createFileRoute,
  Link,
  Outlet,
  useChildMatches,
} from "@tanstack/react-router";
import { Users } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { AiProvidersPanel } from "@/components/ai-providers-panel";
import { AiSettings } from "@/components/ai-settings";
import { CustomerSalesMaster } from "@/components/customer-sales-master";
import { DivisionMaster } from "@/components/division-master";
import { PageHeader } from "@/components/page-header";
import { ProductMaster } from "@/components/product-master";
import { ProfileSettings } from "@/components/profile-settings";
import { TargetSettings } from "@/components/target-settings";
import { ThresholdSettings } from "@/components/threshold-settings";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WhatsAppSettings } from "@/components/whatsapp-settings";
import { googleConnectErrorMessage } from "@/lib/google";

const TABS = [
  "profile",
  "products",
  "divisions",
  "customers",
  "sales",
  "thresholds",
  "targets",
  "api",
  "whatsapp",
] as const;
type SettingsTab = (typeof TABS)[number];

const TAB_LABELS: Record<SettingsTab, string> = {
  profile: "Profil",
  products: "Produk",
  divisions: "Divisi",
  customers: "Customer",
  sales: "Sales",
  thresholds: "Ambang",
  targets: "Target",
  api: "API & AI",
  whatsapp: "WhatsApp",
};

const searchSchema = z.object({
  tab: z.enum(TABS).optional().catch(undefined),
  // Kode error dari redirect Better Auth setelah connect Google (`?error=<code>`).
  error: z.string().max(100).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/settings")({
  validateSearch: searchSchema,
  component: SettingsPage,
});

function SettingsPage() {
  const { me } = Route.useRouteContext();
  const { tab, error: connectError } = Route.useSearch();
  const navigate = Route.useNavigate();
  const childMatches = useChildMatches();
  const { permissions } = me;

  // Tampilkan hasil connect Google sekali, lalu bersihkan `?error=` dari URL.
  useEffect(() => {
    if (!connectError) return;
    toast.error(googleConnectErrorMessage(connectError));
    void navigate({
      search: (prev) => ({ ...prev, error: undefined }),
      replace: true,
    });
  }, [connectError, navigate]);

  // `settings.tenants*` adalah route anak (Settings > Tim) dengan halaman
  // sendiri, jadi tab Master Data tidak ditampilkan.
  if (childMatches.length > 0) {
    return <Outlet />;
  }

  // Tab mengikuti flag izin dari `/api/me`. Server tetap menegakkan aturan.
  const available = TABS.filter((key) => {
    switch (key) {
      case "products":
        return permissions.manageProducts;
      case "divisions":
        return permissions.manageDivisions;
      case "profile":
        return true;
      case "thresholds":
      case "targets":
        return permissions.manageSettings;
      case "whatsapp":
        return me.actor.isAdmin;
      case "api":
        return permissions.manageAiProviders || permissions.manageSettings;
      default:
        return permissions.mergeMasterData;
    }
  });
  const active = tab && available.includes(tab) ? tab : available[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Pengaturan"
        title="Settings"
        description="Profil Anda, master data, dan pengaturan AI dalam satu tempat."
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
          <TabsContent value="profile" className="pt-2">
            <ProfileSettings me={me} />
          </TabsContent>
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
          {available.includes("whatsapp") ? (
            <TabsContent value="whatsapp" className="pt-2">
              <WhatsAppSettings tenants={me.tenants.access} />
            </TabsContent>
          ) : null}
          {available.includes("api") ? (
            <TabsContent value="api" className="flex flex-col gap-10 pt-2">
              {permissions.manageAiProviders ? <AiProvidersPanel /> : null}
              {permissions.manageSettings ? <AiSettings /> : null}
            </TabsContent>
          ) : null}
        </Tabs>
      ) : null}
    </div>
  );
}
