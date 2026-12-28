import { holdsDeals } from "@shared/tenant";
import {
  createFileRoute,
  Outlet,
  redirect,
  useChildMatches,
} from "@tanstack/react-router";
import {
  Activity,
  ArrowLeft,
  Bell,
  Bot,
  Boxes,
  Building2,
  Contact,
  Gauge,
  History,
  LayoutGrid,
  Package,
  Timer,
  UserRound,
  Users,
} from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { AiProvidersPanel } from "@/components/ai-providers-panel";
import { AiSettings } from "@/components/ai-settings";
import { AutomationSettings } from "@/components/automation-settings";
import { CustomerSalesMaster } from "@/components/customer-sales-master";
import { DivisionMaster } from "@/components/division-master";
import { IntegrationSettings } from "@/components/integration-settings";
import { NotificationSettings } from "@/components/notification-settings";
import { PageHeader } from "@/components/page-header";
import { ProductMaster } from "@/components/product-master";
import { ProfileSettings } from "@/components/profile-settings";
import { IntegrationAudit, SystemStatus } from "@/components/system-settings";
import { ThresholdSettings } from "@/components/threshold-settings";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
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
  "integrations",
  "system",
  "audit",
] as const;
type SettingsTab = Exclude<(typeof TABS)[number], "whatsapp"> | "tenants";

const TAB_LABELS: Record<SettingsTab, string> = {
  profile: "Profil",
  notifications: "Notifikasi",
  products: "Produk",
  divisions: "Divisi",
  tenants: "Keanggotaan Tim",
  customers: "Customer",
  sales: "Sales",
  thresholds: "Ambang",
  automation: "Otomasi",
  api: "API & AI",
  integrations: "Integrasi",
  system: "Status Sistem",
  audit: "Riwayat Audit",
};

const tabIcons = {
  profile: UserRound,
  notifications: Bell,
  products: Package,
  divisions: Boxes,
  tenants: Users,
  customers: Building2,
  sales: Contact,
  thresholds: Gauge,
  automation: Timer,
  api: Bot,
  integrations: LayoutGrid,
  system: Activity,
  audit: History,
} satisfies Record<SettingsTab, typeof Users>;

const sections: { name: string; tabs: SettingsTab[] }[] = [
  { name: "Akun", tabs: ["profile", "notifications"] },
  {
    name: "Master Data",
    tabs: ["products", "divisions", "tenants", "customers", "sales"],
  },
  {
    name: "Operasional",
    tabs: ["thresholds", "automation", "api"],
  },
  { name: "Administrasi", tabs: ["integrations", "system", "audit"] },
];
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

  // Tab mengikuti flag izin dari `/api/me`. Server tetap menegakkan aturan.
  const available = ([...TABS, "tenants"] as const).filter((key) => {
    switch (key) {
      case "tenants":
        return permissions.manageTenants;
      case "products":
        return permissions.manageProducts;
      case "divisions":
        return permissions.manageDivisions;
      case "profile":
      case "notifications":
        return true;
      case "automation":
      case "integrations":
      case "system":
      case "audit":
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
  const denied = !!tab && !available.some((key) => key === tab);
  const child = childMatches.length > 0;
  useEffect(() => {
    if (child || (!connectError && !denied)) return;
    if (connectError) toast.error(googleConnectErrorMessage(connectError));
    if (denied)
      toast.error("Bagian ini tidak tersedia untuk akun atau tim Anda.", {
        id: "settings-access",
      });
    void navigate({
      search: (prev) => ({
        ...prev,
        tab: denied ? "profile" : prev.tab,
        error: undefined,
      }),
      replace: true,
    });
  }, [child, connectError, denied, navigate]);
  const active = child
    ? "tenants"
    : (available.find((key) => key === tab) ?? "profile");
  const detail =
    active === "whatsapp" ||
    (active === "api" && available.includes("integrations"));
  const selected = detail ? "integrations" : active;
  const groups = sections
    .map((section) => ({
      ...section,
      tabs: section.tabs.filter(
        (key) =>
          available.includes(key) &&
          !(key === "api" && available.includes("integrations")),
      ),
    }))
    .filter((section) => section.tabs.length);
  const choose = (value: string) => {
    if (value === "tenants") {
      void navigate({ to: "/settings/tenants", search: {}, replace: true });
    } else {
      void navigate({
        to: "/settings",
        search: { tab: value as (typeof TABS)[number] },
        replace: true,
      });
    }
  };
  const aiPanel = (
    <div className="flex min-w-0 flex-col gap-10">
      {permissions.manageAiProviders ? <AiProvidersPanel /> : null}
      {permissions.manageSettings ? <AiSettings /> : null}
    </div>
  );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader title="Pengaturan" />
      <Tabs
        orientation="vertical"
        value={selected}
        onValueChange={choose}
        className="min-w-0 flex-col gap-5 lg:flex-row lg:gap-8 [&>[data-slot=tabs-content]]:min-w-0"
      >
        <div className="flex flex-col gap-2 lg:w-52 lg:shrink-0">
          <div className="lg:hidden">
            <Select value={selected} onValueChange={choose}>
              <SelectTrigger aria-label="Bagian Pengaturan" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groups.map((group) => (
                  <SelectGroup key={group.name}>
                    <SelectLabel className="font-semibold uppercase tracking-wider text-muted-foreground">
                      {group.name}
                    </SelectLabel>
                    {group.tabs.map((key) => (
                      <SelectItem key={key} value={key}>
                        {TAB_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          <TabsList
            aria-label="Bagian Pengaturan"
            className="hidden w-full items-stretch gap-1 rounded-xl bg-transparent p-0 lg:flex"
          >
            {groups.map((group) => (
              <fieldset
                key={group.name}
                aria-label={group.name}
                className="flex flex-col gap-0.5 border-t border-border pt-3 mt-2 first:mt-0 first:border-0 first:pt-0"
              >
                {groups.length > 1 && (
                  <span className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.name}
                  </span>
                )}
                {group.tabs.map((key) => {
                  const Icon = tabIcons[key];
                  return (
                    <TabsTrigger
                      key={key}
                      value={key}
                      className="h-10 w-full flex-none gap-3 rounded-lg text-foreground dark:text-foreground"
                    >
                      <Icon aria-hidden />
                      {TAB_LABELS[key]}
                    </TabsTrigger>
                  );
                })}
              </fieldset>
            ))}
          </TabsList>
        </div>
        {available.includes("tenants") && (
          <TabsContent value="tenants" className="pt-2">
            <Outlet />
          </TabsContent>
        )}
        <TabsContent value="profile" className="pt-2">
          <ProfileSettings me={me} />
        </TabsContent>
        <TabsContent value="notifications" className="pt-2">
          <NotificationSettings
            hasSubordinates={me.org.subordinate_ids.length > 0}
            isAdmin={me.actor.role === "admin"}
          />
        </TabsContent>
        {available.includes("system") && (
          <TabsContent value="system" className="pt-2">
            <SystemStatus />
          </TabsContent>
        )}
        {available.includes("audit") && (
          <TabsContent value="audit" className="pt-2">
            <IntegrationAudit />
          </TabsContent>
        )}
        {available.includes("integrations") && (
          <TabsContent value="integrations" className="pt-2">
            {detail ? (
              <div className="flex min-w-0 flex-col gap-4">
                <Button
                  variant="link"
                  className="h-auto self-start p-0 has-[>svg]:px-0"
                  onClick={() => choose("integrations")}
                  aria-label="Kembali ke Integrasi"
                >
                  <ArrowLeft aria-hidden /> Integrasi
                </Button>
                {active === "whatsapp" ? (
                  <WhatsAppSettings
                    tenants={me.tenants.access.filter((t) =>
                      holdsDeals(t.division),
                    )}
                  />
                ) : (
                  aiPanel
                )}
              </div>
            ) : (
              <IntegrationSettings
                email={me.actor.email}
                canViewAi={available.includes("api")}
                canViewProviders={permissions.manageAiProviders}
                choose={choose}
              />
            )}
          </TabsContent>
        )}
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
        {available.includes("api") && !available.includes("integrations") && (
          <TabsContent value="api" className="pt-2">
            {aiPanel}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
