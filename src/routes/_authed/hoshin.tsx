// Hoshin Plan: target brand untuk seluruh perusahaan, dan KPI divisi Marketing
// bagi yang punya akses ke timnya.
import { holdsDeals } from "@shared/tenant";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PRODUCT_SORTS, ProductPlan } from "@/components/hoshin/product-plan";
import {
  MARKETING_FILTERS,
  MarketingPlan,
} from "@/components/kpi/marketing-plan";
import { SegmentedControl } from "@/components/segmented-control";

const PLANS = ["product", "marketing"] as const;
type Plan = (typeof PLANS)[number];

const searchSchema = z.object({
  plan: z.enum(PLANS).optional().catch(undefined),
  year: z.coerce.number().int().min(2021).max(2099).optional().catch(undefined),
  currency: z.enum(["USD", "IDR"]).optional().catch(undefined),
  source: z.enum(["report", "won"]).optional().catch(undefined),
  sort: z.enum(PRODUCT_SORTS).optional().catch(undefined),
  brand: z.string().optional().catch(undefined),
  kpi: z.string().optional().catch(undefined),
  columns: z.enum(["summary", "monthly"]).optional().catch(undefined),
  /** Filter Marketing. */
  pic: z.string().max(200).optional().catch(undefined),
  category: z.string().max(60).optional().catch(undefined),
  show: z.enum(MARKETING_FILTERS).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/hoshin")({
  validateSearch: searchSchema,
  component: HoshinPage,
});

function HoshinPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const setSearch = (patch: Partial<z.output<typeof searchSchema>>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });

  const divisions = me.tenants.access.map((team) => team.division);
  const marketing = divisions.includes("marketing");
  const plan: Plan = !marketing
    ? "product"
    : (search.plan ?? (divisions.some(holdsDeals) ? "product" : "marketing"));
  const tabs = marketing ? (
    <SegmentedControl
      label="Rencana"
      value={plan}
      onChange={(next) => setSearch({ plan: next })}
      options={[
        { value: "product", label: "Produk" },
        { value: "marketing", label: "Marketing" },
      ]}
    />
  ) : null;

  const shared = {
    search,
    setSearch,
    tabs,
    canEdit: me.permissions.manageSettings,
  };
  return plan === "marketing" ? (
    <MarketingPlan {...shared} />
  ) : (
    <ProductPlan {...shared} />
  );
}
