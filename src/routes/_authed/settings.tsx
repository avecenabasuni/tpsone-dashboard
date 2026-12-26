import { holdsDeals } from "@shared/tenant";
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useChildMatches,
} from "@tanstack/react-router";
import { Users } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { AiProvidersPanel } from "@/components/ai-providers-panel";
import { AiSettings } from "@/components/ai-settings";
import { AutomationSettings } from "@/components/automation-settings";
import { CustomerSalesMaster } from "@/components/customer-sales-master";
import { DivisionMaster } from "@/components/division-master";
import { NotificationSettings } from "@/components/notification-settings";
import { PageHeader } from "@/components/page-header";
import { ProductMaster } from "@/components/product-master";
import { ProfileSettings } from "@/components/profile-settings";
import { ThresholdSettings } from "@/components/threshold-settings";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WhatsAppSettings } from "@/components/whatsapp-settings";
import { googleConnectErrorMessage } from "@/lib/google";

const TABS = [
  "profile",
  "notifications",
  "products",
  "divisions",
  "customers",
  "sales",
  "thresholds",
  "automation",
  "api",
  "whatsapp",
] as const;
type SettingsTab = (typeof TABS)[number];

const TAB_LABELS: Record<SettingsTab, string> = {
  profile: "Profil",
  notifications: "Notifikasi",
  products: "Produk",
  divisions: "Divisi",
  customers: "Customer",
  sales: "Sales",
  thresholds: "Ambang",
  automation: "Otomasi",
  api: "API & AI",
  whatsapp: "WhatsApp",
};

const searchSchema = z.object({
  // `targets` = tab lama, sekarang halaman Hoshin Plan.
  tab: z
    .enum([...TABS, "targets"])
    .optional()
    .catch(undefined),
  // Kode error dari redirect Better Auth setelah connect Google (`?error=<code>`).
  error: z.string().max(100).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/settings")({
  validateSearch: searchSchema,
  beforeLoad: ({ search }) => {
    if (search.tab === "targets") {
      throw redirect({ to: "/hoshin", replace: true });
    }
  },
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
      case "notifications":
        return true;
      case "automation":
        return me.actor.isAdmin;
      case "thresholds":
        return permissions.manageSettings;
      case "whatsapp":
        return me.actor.isAdmin;
      case "api":
        return permissions.manageAiProviders || permissions.manageSettings;
      default:
        return permissions.mergeMasterData;
    }
  });
  const active = available.find((key) => key === tab) ?? available[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Pengaturan"
        actions={
          permissions.manageTenants ? (
            <Button asChild variant="outline">
              <Link to="/settings/tenants">
                <Users />
                Kelola tim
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
          <div className="sm:hidden">
            <Select
              value={active}
              onValueChange={(value) =>
                void navigate({
                  search: { tab: value as SettingsTab },
                  replace: true,
                })
              }
            >
              <SelectTrigger aria-label="Bagian pengaturan" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {available.map((key) => (
                  <SelectItem key={key} value={key}>
                    {TAB_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <TabsList className="hidden max-w-full justify-start overflow-x-auto sm:flex [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {available.map((key) => (
              <TabsTrigger key={key} value={key} className="flex-none">
                {TAB_LABELS[key]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="profile" className="pt-2">
            <ProfileSettings me={me} />
          </TabsContent>
          <TabsContent value="notifications" className="pt-2">
            <NotificationSettings
              hasSubordinates={me.org.subordinate_ids.length > 0}
              isAdmin={me.actor.role === "admin"}
            />
          </TabsContent>
          {available.includes("automation") ? (
            <TabsContent value="automation" className="pt-2">
              <AutomationSettings />
            </TabsContent>
          ) : null}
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
          {available.includes("whatsapp") ? (
            <TabsContent value="whatsapp" className="pt-2">
              <WhatsAppSettings
                tenants={me.tenants.access.filter((t) =>
                  holdsDeals(t.division),
                )}
              />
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
