// Synthetic fixtures for the standalone UI preview. Never imported by the production build.
import { statusOfStage } from "../shared/funnel-status";
import { STAGES } from "../shared/stages";
import type { ProjectView } from "../shared/types";

const tenant = { id: "demo-team", name: "Demo Team" };
const people = ["Alex", "Morgan", "Taylor", "Jordan"].map((name, i) => ({
  id: "demo-" + i,
  short_name: name,
  full_name: name + " Demo",
  active: true,
}));
const me = {
  actor: {
    personnelId: people[0].id,
    email: "demo@example.invalid",
    fullName: "Alex Demo",
    shortName: "Alex",
    role: "admin",
    isAdmin: true,
  },
  permissions: {
    manageUsers: true,
    manageSettings: true,
    manageProducts: true,
    manageDivisions: true,
    manageTeamRecords: true,
    mergeMasterData: true,
    manageSuggestions: true,
    manageTenants: true,
    manageActivityTypes: true,
  },
  tenants: {
    access: [
      {
        ...tenant,
        division: "tps",
        role: "tenant_admin",
        manage_records: true,
        manage_products: true,
        add_products: true,
        can_create: true,
      },
    ],
    selected: [tenant.id],
  },
  org: { subordinate_ids: people.slice(1).map((p) => p.id) },
};
function kpi(n: number) {
  return {
    projects_handled: n,
    close_won: Math.round(n * 0.22),
    close_lost: Math.round(n * 0.08),
    poc: Math.round(n * 0.25),
    bundle: 3,
    pipeline_count: Math.round(n * 0.65),
    pipeline_value_idr: n * 120_000_000,
    pipeline_value_usd: n * 750,
    win_rate: 0.73,
  };
}
function stages(n: number) {
  return Object.fromEntries(
    STAGES.map((s, i) => [
      s.key,
      Math.max(1, Math.round(n * [1, 0.8, 0.6, 0.5, 0.25, 0.3, 0.22, 0.08][i])),
    ]),
  );
}
function monthOffset(month: string, offset: number) {
  const d = /^\d{4}-\d{2}$/.test(month)
    ? new Date(month + "-01T00:00:00Z")
    : new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offset);
  return d.toISOString().slice(0, 7);
}
function report(url: URL) {
  const month =
    url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
  const scoped = url.searchParams.has("tps");
  const members = scoped ? people.slice(0, 1) : people;
  const n = scoped ? 12 : 48;
  const counts = stages(n);
  const cert = {
    training: 3,
    certification: 2,
    training_planned: 1,
    training_done: 2,
    certification_planned: 1,
    certification_passed: 1,
    certification_failed: 0,
    ongoing: 1,
  };
  const base = monthOffset(month, 0);
  return {
    month,
    previous_month: monthOffset(month, -1),
    kpi: kpi(n),
    kpi_delta: { ...kpi(4), win_rate: 0.04 },
    trend: Array.from({ length: 6 }, (_, i) => ({
      month: monthOffset(month, i - 5),
      kpi: kpi(Math.max(3, n - (5 - i) * 3)),
    })),
    funnel: STAGES.map((s) => ({
      stage: s.key,
      label: s.label,
      count: counts[s.key],
    })),
    by_tenant: null,
    by_division: null,
    breakdown: {
      rows: members.map((p, i) => ({
        personnel: { ...p, active_member: true },
        tenant,
        projects_handled: 12,
        stages: stages(12),
      })),
      total: {
        personnel: {
          id: "total",
          short_name: "Total",
          full_name: "Total",
          active: true,
        },
        projects_handled: n,
        stages: counts,
      },
    },
    productivity: {
      weeks: [1, 8, 15, 22].map((d) => ({
        start: base + "-" + String(d).padStart(2, "0"),
        end: base + "-" + String(d + 6).padStart(2, "0"),
      })),
      series: members.map((p, i) => ({
        personnel_id: p.id,
        short_name: p.short_name,
        counts: [6 + i, 10 - i, 8 + i, 12 - i],
      })),
    },
    cert_recap: {
      rows: members.map((p) => ({ personnel: p, tenants: [tenant], ...cert })),
      total: {
        personnel: {
          id: "total",
          short_name: "Total",
          full_name: "Total",
          active: true,
        },
        ...Object.fromEntries(
          Object.entries(cert).map(([key, value]) => [
            key,
            value * members.length,
          ]),
        ),
      },
    },
    attention: {
      stale: [
        {
          id: "demo-project-1",
          customer_name: "Example Company A",
          owner_id: people[0].id,
          owner_short_name: people[0].short_name,
          days: 18,
        },
      ],
      poc_too_long: [
        {
          id: "demo-project-2",
          customer_name: "Example Company B",
          owner_id: people[0].id,
          owner_short_name: people[0].short_name,
          days: 25,
        },
      ],
      expiring_certs: [
        {
          id: "demo-cert",
          name: "Demo Cloud Certification",
          personnel_short_name: people[0].short_name,
          expiry: base + "-28",
        },
      ],
    },
  };
}
const projects: ProjectView[] = Array.from({ length: 5 }, (_, i) => ({
  id: "demo-project-" + (i + 1),
  tenant,
  customer: {
    id: "demo-customer-" + i,
    name: "Example Company " + String.fromCharCode(65 + i),
  },
  owner: people[i % people.length],
  sales_person: null,
  sales_division: null,
  products: [],
  product_ids: [],
  is_bundle: false,
  deal_value: 950_000_000 - i * 125_000_000,
  deal_currency: "IDR",
  bant_budget: 25,
  bant_authority: 0,
  bant_need: 25,
  bant_timeline: 0,
  bant_total: 50,
  priority: "medium",
  poc_decision: "review",
  poc_start: null,
  poc_end: null,
  poc_result: null,
  notes: null,
  current_stage: STAGES[(i + 2) % 6].key,
  is_closed: false,
  funnel_status: statusOfStage(STAGES[(i + 2) % 6].key),
  divisions: [
    {
      tenant,
      division: "tps",
      owner: people[i % people.length],
      is_origin: true,
      can_leave: false,
    },
    ...(i === 0
      ? [
          {
            tenant: { id: "demo-ps-team", name: "Demo PS Team" },
            division: "ps" as const,
            owner: people[1],
            is_origin: false,
            can_leave: false,
          },
        ]
      : []),
  ],
  first_activity: "2026-12-01",
  last_update: "2026-12-10",
  days_since_update: 7,
  closed_on: null,
  aging_card: 16,
  aging_poc: null,
  is_stale: false,
  is_poc_too_long: false,
  can_edit: false,
  can_delete: false,
  created_at: 0,
  updated_at: 0,
}));
const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const url = new URL(raw, location.origin);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/"))
    return originalFetch(input, init);
  const method = (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  const p = url.pathname.replace(/\/$/, "");
  if (method !== "GET")
    return Response.json(
      { error: { message: "UI preview is read-only." } },
      { status: 403 },
    );
  if (p === "/api/me") return Response.json(me);
  if (p === "/api/google/status") return Response.json({ status: "connected" });
  if (p === "/api/reports/summary") return Response.json(report(url));
  if (p === "/api/projects")
    return Response.json({
      items: projects,
      total: projects.length,
      page: 1,
      page_size: 20,
    });
  if (p === "/api/projects/link-candidates") return Response.json([]);
  if (p.startsWith("/api/projects/")) {
    const item = projects.find((x) => x.id === p.split("/").pop());
    if (item) return Response.json({ ...item, stages: [] });
  }
  if (
    ["/api/activities", "/api/certifications", "/api/suggestions"].includes(p)
  )
    return Response.json({ items: [] });
  if (
    [
      "/api/products",
      "/api/divisions",
      "/api/personnel",
      "/api/activity-types",
      "/api/certifications/issuers",
      "/api/suggestions/implemented",
    ].includes(p)
  )
    return Response.json([]);
  if (p === "/api/settings/public")
    return Response.json({ stale_days: 14, poc_warn_days: 21 });
  return Response.json(
    { error: { message: "This endpoint is not included in the UI preview." } },
    { status: 501 },
  );
};
const badge = document.createElement("div");
badge.textContent = "UI PREVIEW · SYNTHETIC DATA · READ ONLY";
badge.setAttribute("role", "status");
badge.style.cssText =
  "position:fixed;z-index:9999;bottom:8px;right:8px;padding:6px 10px;border-radius:6px;background:#172554;color:white;font:11px system-ui;pointer-events:none";
document.body.append(badge);
