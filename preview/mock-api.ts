// Synthetic fixtures for the standalone UI preview. Never imported by production.
import { bantPocDecision, bantPriority } from "../shared/bant";
import { todayJakarta } from "../shared/dates";
import { expiryStatus } from "../shared/expiry";
import { isClosedFunnelStatus, statusOfStage } from "../shared/funnel-status";
import { splitEvenly, sum } from "../shared/hoshin";
import { AI_DAILY_LIMIT_DEFAULT } from "../shared/schemas/settings";
import { STAGES, type StageKey } from "../shared/stages";
import { TENANT_HEADER, type TenantDivision } from "../shared/tenant";
import type {
  ActivityTypeView,
  ActivityView,
  CertificationView,
  DivisionView,
  MeResponse,
  NextStep,
  NextStepDeal,
  NextSteps,
  PersonnelView,
  ProductView,
  ProjectDetailView,
  ProjectSuggestions,
  ProjectView,
  ReportCertCounts,
  ReportKpi,
  ReportSummary,
  SavedStep,
  TargetView,
  TenantAccessView,
} from "../shared/types";
import {
  commercial,
  dealQuarter,
  funnelSummary,
  insights,
  technical,
} from "./mock-dashboard";
import { kpis, marketingTeam } from "./mock-kpis";
import { notificationFixture } from "./mock-notifications";
import { previewRenewals } from "./mock-renewals";

type DealTeam = TenantAccessView & { division: TenantDivision };
const teams: DealTeam[] = [
  "TPS 1",
  "TPS 2",
  "PS 1",
  "PS 2",
  "PS 3",
  "PS 4",
].map((name, i) => ({
  id: "demo-team-" + i,
  name,
  division: i < 2 ? "tps" : "ps",
  role: "tenant_admin",
  manage_records: true,
  manage_products: true,
  add_products: true,
  can_create: true,
}));
// Marketing punya KPI sendiri; data deal di bawah hanya untuk tim TPS dan PS.
const access: TenantAccessView[] = [...teams, marketingTeam];
const allIds = access.map((team) => team.id);
function targets(year: number): TargetView[] {
  return ["Example Cloud", "Example Storage", "Example Network"].map(
    (product_name, i) => {
      const months = splitEvenly((i + 1) * 1_200_000);
      const quarter = (n: number) => sum(months.slice(n * 3, n * 3 + 3));
      return {
        id: `target-${year}-${i}`,
        product_name,
        year,
        currency: "USD",
        q1: quarter(0),
        q2: quarter(1),
        q3: quarter(2),
        q4: quarter(3),
        total: sum(months),
        updated_at: 0,
        months,
        actuals: months.map((value, n) =>
          n < 6 ? value + (n - 3) * 20_000 : 0,
        ),
        tier: i + 1,
        fy_start: `${year}-01`,
        principal_ytd: null,
        previous_actual: null,
        usd_idr_rate: null,
        aliases: [],
      };
    },
  );
}

let selected = [...allIds];
const now = new Date();
const today = now.toISOString().slice(0, 10);
const currentMonth = today.slice(0, 7);
function monthOffset(month: string, offset: number) {
  const base = /^\d{4}-\d{2}$/.test(month) ? month : currentMonth;
  const date = new Date(base + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
const months = Array.from({ length: 6 }, (_, i) =>
  monthOffset(currentMonth, i - 5),
);
function day(month: string, value: number) {
  const max = month === currentMonth ? Number(today.slice(8)) : 28;
  return month + "-" + String(Math.min(max, value)).padStart(2, "0");
}
const stamp = (date: string) => Date.parse(date + "T00:00:00Z");
const elapsed = (date: string) =>
  Math.max(0, Math.floor((stamp(today) - stamp(date)) / 86400000));
const products: ProductView[] = teams.flatMap((tenant, i) =>
  ["Observability", "Cloud Platform", "Network Security", "Data Protection"]
    .slice(i % 2, (i % 2) + 3)
    .map((name, j) => ({
      id: tenant.id + "-product-" + j,
      name,
      brand_key: name.toLowerCase(),
      color: ["#6366f1", "#0ea5e9", "#14b8a6"][j],
      active: true,
      tenant,
      created_at: 0,
      updated_at: 0,
    })),
);
const salesDivisions: DivisionView[] = ["ERI", "CI", "FSI", "ISD", "CME"].map(
  (code, i) => ({ id: "demo-sales-" + i, code, name: code, active: true }),
);
function member(
  id: string,
  name: string,
  membership: TenantAccessView[],
  role: PersonnelView["role"],
): PersonnelView {
  const held = products.filter((p) =>
    membership.some((t) => t.id === p.tenant.id),
  );
  return {
    id,
    email: id + "@example.invalid",
    full_name: name + " Demo",
    short_name: name,
    title: role === "admin" ? "Preview Administrator" : "Specialist",
    role,
    is_admin: role === "admin",
    supervisor_id: null,
    active: true,
    linked: true,
    memberships: membership.map((tenant) => ({
      tenant,
      active: true,
      is_tenant_admin: role === "admin",
    })),
    product_ids: held.map((p) => p.id),
    products: held,
    created_at: 0,
    updated_at: 0,
  };
}
const admin = member("demo-admin", "Alex", teams, "admin");
// Data organisasi sintetis untuk halaman Tim. Admin di luar jalur pelaporan.
const gm = {
  ...member("demo-gm", "Laras", teams, "gm"),
  title: "General Manager",
};
const managers = (["tps", "ps"] as const).map((division) => ({
  ...member(
    `demo-manager-${division}`,
    division === "tps" ? "Agus" : "Indah",
    teams.filter((t) => t.division === division),
    "manager",
  ),
  supervisor_id: gm.id,
  title: division.toUpperCase(),
}));
const supervisors = teams.map((team, i) => ({
  ...member(
    `demo-spv-${i}`,
    ["Dewi", "Tegar", "Ilham", "Sari", "Wira", "Rosa"][i] ?? team.name,
    [team],
    "spv",
  ),
  supervisor_id: `demo-manager-${team.division}`,
  title: team.name,
}));
const names = [
  "Raka",
  "Nadia",
  "Dimas",
  "Sinta",
  "Reno",
  "Maya",
  "Arif",
  "Tara",
  "Fajar",
  "Lina",
  "Rian",
  "Nina",
  "Bayu",
  "Dara",
  "Aldi",
  "Rani",
  "Rafi",
  "Dina",
  "Bima",
  "Citra",
  "Rizky",
  "Ayu",
  "Doni",
  "Nara",
];
const staff = teams.flatMap((team, i) =>
  names.slice(i * 4, i * 4 + 4).map((name, j) => ({
    ...member(`demo-person-${i}-${j}`, name, [team], "staff"),
    supervisor_id: `demo-spv-${i}`,
  })),
);
const people = [admin, ...staff];
const directory = [admin, gm, ...managers, ...supervisors, ...staff];
const me: MeResponse = {
  actor: {
    personnelId: admin.id,
    email: admin.email,
    fullName: admin.full_name,
    shortName: admin.short_name,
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
    manageAiProviders: true,
  },
  tenants: { access, selected },
  org: { subordinate_ids: staff.map((p) => p.id) },
};
const teamPeople = (ids: string[]) =>
  people.filter((p) => p.memberships.some((m) => ids.includes(m.tenant.id)));
const matchProject = (p: ProjectView, ids: string[], owner?: string) =>
  p.divisions.some(
    (d) => ids.includes(d.tenant.id) && (!owner || d.owner.id === owner),
  );
const sectors = [
  "Banking",
  "Energy",
  "Retail",
  "Logistics",
  "Healthcare",
  "Manufacturing",
  "Telecom",
  "Education",
  "Insurance",
  "Technology",
];
/** A renewal for won deals, so the preview shows the suggestion card. */
function suggestionsFor(
  project: ProjectDetailView | undefined,
  dismissed: boolean,
): ProjectSuggestions {
  const none = { items: [], draft: null, renews: null, renewed_by: null };
  if (!project || dismissed || project.funnel_status !== "won") return none;
  const due = day(monthOffset(todayJakarta().slice(0, 7), 1), 15);
  return {
    ...none,
    items: [{ kind: "renewal", state: "60", due }],
    draft: {
      renewal_of: project.id,
      tenant: project.tenant,
      owner: project.owner,
      customer: project.customer,
      sales_person: project.sales_person,
      sales_division: project.sales_division,
      products: project.products,
      deal_type: "renewal",
      deal_value: project.deal_value,
      deal_currency: project.deal_currency,
      distributor: project.distributor,
      target_close_month: due.slice(0, 7),
    },
  };
}
let nextSteps: NextStep[] = [];
let savedSteps: SavedStep[] = [];
const stepDeal = (p: ProjectDetailView): NextStepDeal => ({
  id: p.id,
  customer: p.customer.name,
  products: p.products.map((product) => product.name),
  can_edit: p.can_edit,
});
/** Contoh saran untuk satu deal: meeting, pesan ke rekan, dan tugas. */
function exampleSteps(p: ProjectDetailView, limit: number): NextStep[] {
  const base = {
    due: todayJakarta(),
    due_time: null,
    contact: null,
    subject: null,
    message: null,
    created_at: Date.now(),
    outdated: false,
    deal: stepDeal(p),
  };
  const sales = p.sales_person?.name ?? "sales";
  return (
    [
      {
        ...base,
        id: `${p.id}-meeting`,
        kind: "meeting",
        title: `Minta ${sales} atur meeting dengan ${p.customer.name}`,
        reason: "Deal ini belum diupdate dan belum ada keputusan customer.",
        due_time: "10:00",
        contact: {
          type: "sales",
          id: p.sales_person?.id ?? null,
          name: sales,
          email: "sales@example.invalid",
        },
        subject: `Rencana meeting dengan ${p.customer.name}`,
        message: `Halo ${sales},\n\nBoleh dibantu atur meeting dengan customer minggu ini untuk membahas langkah berikutnya?\n\nTerima kasih.`,
      },
      {
        ...base,
        id: `${p.id}-message`,
        kind: "message",
        title: `Tanyakan status deal registration ke ${admin.full_name}`,
        reason: "Deal registration masih kosong padahal deal sudah berjalan.",
        contact: {
          type: "colleague",
          id: admin.id,
          name: admin.full_name,
          email: "rekan@example.invalid",
        },
        subject: "Status deal registration",
        message:
          "Halo, apakah deal registration untuk deal ini sudah diajukan?",
      },
      {
        ...base,
        id: `${p.id}-task`,
        kind: "task",
        title: "Siapkan ringkasan hasil teknis untuk proposal",
        reason: "Tahap berikutnya butuh dokumen ini.",
      },
    ] satisfies NextStep[]
  ).slice(0, limit);
}
/** Meniru `/next-steps` di server. Hanya data contoh di memori. */
function nextStepsFixture(
  path: string,
  method: string,
  ids: string[],
  filters: Record<string, string>,
  body: Record<string, unknown>,
): Response | null {
  const own = path.match(/^\/api\/projects\/([^/]+)\/next-steps$/)?.[1];
  const visible = projects.filter(
    (x) =>
      matchProject(x, ids, filters.tps) &&
      matchesOwners(x, filters.tps_owner, filters.ps_owner),
  );
  if (own || path === "/api/next-steps") {
    const deals = own
      ? visible.filter((x) => x.id === own)
      : visible.filter((x) => !x.is_closed && x.is_stale).slice(0, 5);
    if (method === "POST") {
      const made = deals.flatMap((x) => exampleSteps(x, own ? 3 : 1));
      nextSteps = [
        ...nextSteps.filter((s) => !deals.some((x) => x.id === s.deal.id)),
        ...made,
      ];
    }
    const shown = <T extends { deal: NextStepDeal }>(rows: T[]) =>
      rows
        .filter((s) => visible.some((x) => x.id === s.deal.id))
        .filter((s) => !own || s.deal.id === own);
    return Response.json({
      items: shown(nextSteps).filter((s) => !dismissedSteps.has(s.id)),
      saved: shown(savedSteps),
      ...(method === "POST" && !own ? { checked: deals.length } : {}),
    } satisfies NextSteps);
  }
  const record = path.match(/^\/api\/intelligence\/records\/(.+)$/)?.[1];
  if (record && savedSteps.some((s) => s.id === record)) {
    savedSteps = savedSteps.filter((s) => s.id !== record);
    return Response.json({ ok: true });
  }
  const id = path.match(/^\/api\/next-steps\/([^/]+)(\/save)?$/)?.[1];
  const step = nextSteps.find((s) => s.id === id);
  if (!step) return null;
  if (method === "PUT") {
    // Baris yang diabaikan tetap ada supaya bisa dikembalikan.
    dismissedSteps[body.dismissed ? "add" : "delete"](step.id);
    return Response.json({ dismissed: body.dismissed === true });
  }
  nextSteps = nextSteps.filter((s) => s !== step);
  savedSteps = [
    ...savedSteps,
    {
      id: `saved-${step.id}`,
      summary: step.title,
      assignee: admin.full_name,
      deadline: step.due,
      deadline_time: step.due_time,
      version: 1,
      can_edit: true,
      deal: step.deal,
    },
  ];
  return Response.json({ id: step.id }, { status: 201 });
}
const dismissedSteps = new Set<string>();
const projectCount = (mi: number, ti: number) => 14 + ti * 2 + (mi % 3) * 2;
const projects: ProjectDetailView[] = months.flatMap((month, mi) =>
  teams.flatMap((tenant, ti) =>
    Array.from({ length: projectCount(mi, ti) }, (_, j) => {
      const id = "demo-project-" + mi + "-" + ti + "-" + j;
      const owner = j % 7 === 0 ? admin : staff[ti * 4 + (j % 4)];
      const stage = STAGES[(j * 3 + ti + mi) % STAGES.length].key;
      const status = j % 17 === 16 ? "dropped" : statusOfStage(stage);
      const closed = isClosedFunnelStatus(status);
      const date = day(month, 2 + ((j * 5 + ti) % 25));
      const last = day(month, 5 + ((j * 7 + ti) % 24));
      const aging = elapsed(last);
      const held = products.filter((p) => p.tenant.id === tenant.id);
      const chosen = j % 5 === 0 ? held.slice(0, 2) : [held[j % held.length]];
      const sales = salesDivisions[(ti + j) % salesDivisions.length];
      const score = ((j % 4) + 1) * 25;
      const partnerIndex = ti < 2 ? 2 + ti + 2 * (j % 2) : ti % 2;
      const partner = teams[partnerIndex];
      const stageKeys: StageKey[] = [
        ...STAGES.filter(
          (s) =>
            s.order < STAGES.find((v) => v.key === stage)!.order &&
            s.group !== "final",
        ).map((s) => s.key),
        stage,
      ];
      return {
        id,
        ...(mi >= 4 && ti === 0 && j === 0
          ? {
              project_name:
                mi === 5 ? "Cloud Migration" : "Security Assessment",
            }
          : {}),
        tenant,
        customer: {
          id: "demo-customer-" + ti + "-" + j,
          name:
            "Example " +
            sectors[(j + ti) % sectors.length] +
            " " +
            String(ti * 30 + j + 1).padStart(3, "0"),
        },
        owner,
        sales_person: { id: sales.id + "-person", name: "Sales " + sales.code },
        sales_division: sales,
        products: chosen,
        product_ids: chosen.map((p) => p.id),
        is_bundle: chosen.length > 1,
        deal_value:
          j % 6 === 0
            ? 8000 + j * 950
            : 90000000 + (j + 1) * (ti + 2) * 17000000,
        deal_currency: j % 6 === 0 ? "USD" : "IDR",
        deal_type: (["new", "renewal", null] as const)[j % 3] ?? null,
        target_close_month: j % 4 === 0 ? null : monthOffset(month, 3),
        distributor: null,
        deal_reg: j % 3 === 0 ? "DR-" + (1000 + j) : null,
        bant_budget: score >= 25 ? 25 : 0,
        bant_authority: score >= 50 ? 25 : 0,
        bant_need: score >= 75 ? 25 : 0,
        bant_timeline: score === 100 ? 25 : 0,
        bant_total: score,
        priority: bantPriority(score),
        poc_decision: bantPocDecision(score),
        poc_start: stage === "poc" ? date : null,
        poc_end: null,
        poc_result: null,
        notes: "Synthetic opportunity for UI preview.",
        current_stage: stage,
        is_closed: closed,
        funnel_status: status,
        divisions: [
          {
            tenant,
            division: tenant.division,
            owner,
            is_origin: true,
            can_leave: false,
          },
          {
            tenant: partner,
            division: partner.division,
            owner: staff[partnerIndex * 4 + (j % 4)],
            is_origin: false,
            can_leave: false,
          },
        ],
        first_activity: date < last ? date : last,
        last_update: last,
        days_since_update: aging,
        closed_on: closed ? last : null,
        aging_card: elapsed(date),
        aging_poc: stage === "poc" ? elapsed(date) : null,
        is_stale: !closed && aging > 14,
        is_poc_too_long: !closed && stage === "poc" && elapsed(date) > 21,
        can_edit: false,
        can_delete: false,
        created_at: stamp(date),
        updated_at: stamp(last),
        stages: stageKeys.map((key, i) => ({
          id: id + "-stage-" + i,
          stage: key,
          date: last,
        })),
      };
    }),
  ),
);
const activityTypes: ActivityTypeView[] = [
  "Customer meeting",
  "Demo",
  "POC",
  "Technical discussion",
  "Training",
].map((name, i) => ({
  id: "demo-type-" + i,
  name,
  normalized_name: name.toLowerCase(),
}));
const projectById = new Map(projects.map((project) => [project.id, project]));
const activities: ActivityView[] = months.flatMap((month, mi) =>
  teams.flatMap((tenant, ti) =>
    Array.from({ length: 24 + ti * 4 }, (_, j) => {
      const type = activityTypes[(j + mi) % activityTypes.length];
      const date = day(month, 1 + ((j * 3 + ti) % 28));
      const project = projectById.get(
        `demo-project-${mi}-${ti}-${j % projectCount(mi, ti)}`,
      );
      return {
        id: "demo-activity-" + mi + "-" + ti + "-" + j,
        project_id: project?.id,
        project_name: project?.project_name ?? project?.customer.name,
        personnel: j % 8 === 0 ? admin : staff[ti * 4 + (j % 4)],
        type,
        tenant,
        date,
        summary: [
          "Menyepakati ruang lingkup dan jadwal implementasi dengan customer.",
          "Menunjukkan alur pelaporan kepada tim operasional.",
          "Menguji skenario integrasi di lingkungan uji customer.",
          "Meninjau kebutuhan akses bersama tim infrastruktur.",
          "Melatih administrator untuk menyiapkan laporan mingguan.",
        ][(j + mi) % activityTypes.length],
        source: "manual",
        evidence: [],
        can_edit: false,
        created_at: stamp(date),
        updated_at: stamp(date),
      };
    }),
  ),
);
const certExamples = [
  { title: "Associate", status: "pass", month: -2 },
  { title: "Specialist", status: "ongoing", month: 0 },
  { title: "Professional", status: "planned", month: 1 },
  { title: "Workshop", status: "done", month: -1 },
  { title: "Fundamentals", status: "pass", month: -14 },
] as const;
const certifications: CertificationView[] = teams.flatMap((tenant, ti) =>
  Array.from({ length: 21 }, (_, j): CertificationView => {
    const { title, status, month } =
      certExamples[(j === 0 ? ti : j - 1) % certExamples.length];
    const date = day(monthOffset(currentMonth, month), 3 + j);
    const expiry =
      status === "pass"
        ? day(monthOffset(currentMonth, month < -12 ? -2 : ti % 2 ? 8 : 2), 25)
        : null;
    const product = products.filter((p) => p.tenant.id === tenant.id)[j % 3];
    return {
      id: `demo-cert-${ti}-${j}`,
      personnel: j === 0 ? admin : staff[ti * 4 + Math.floor((j - 1) / 5)],
      issuer: "Example Academy",
      product,
      name: `${product.name} ${title}`,
      kind: status === "done" ? "training" : "certification",
      status,
      date,
      expiry,
      expiry_status: expiryStatus(expiry, today),
      can_edit: false,
      tenants: [tenant],
      created_at: stamp(date),
      updated_at: stamp(date),
    };
  }),
);
function kpi(rows: ProjectDetailView[]): ReportKpi {
  const open = rows.filter((p) => !p.is_closed);
  // Match report-aggregate: both the summary and member totals count reached stages.
  const { close_won: won, close_lost: lost, poc } = stages(rows);
  return {
    projects_handled: rows.length,
    close_won: won,
    close_lost: lost,
    poc,
    bundle: rows.filter((p) => p.is_bundle).length,
    pipeline_count: open.length,
    pipeline_value_idr: open
      .filter((p) => p.deal_currency === "IDR")
      .reduce((sum, p) => sum + p.deal_value, 0),
    pipeline_value_usd: open
      .filter((p) => p.deal_currency === "USD")
      .reduce((sum, p) => sum + p.deal_value, 0),
    win_rate: won + lost ? won / (won + lost) : null,
  };
}
function stages(rows: ProjectDetailView[]): Record<StageKey, number> {
  return Object.fromEntries(
    STAGES.map((s) => [
      s.key,
      rows.filter((p) => p.stages.some((v) => v.stage === s.key)).length,
    ]),
  ) as Record<StageKey, number>;
}
const totalPerson = {
  id: "total",
  short_name: "Total",
  full_name: "Total",
  active: true,
};
function certCounts(
  personnel: ReportCertCounts["personnel"],
  rows: CertificationView[],
): ReportCertCounts {
  const count = (kind: string, status?: string) =>
    rows.filter((c) => c.kind === kind && (!status || c.status === status))
      .length;
  return {
    personnel,
    training: count("training"),
    certification: count("certification"),
    training_planned: count("training", "planned"),
    training_done: count("training", "done"),
    certification_planned: count("certification", "planned"),
    certification_passed: count("certification", "pass"),
    certification_failed: count("certification", "failed"),
    ongoing: rows.filter((c) => c.status === "ongoing").length,
  };
}
function report(url: URL, ids: string[]): ReportSummary {
  const month = url.searchParams.get("month") || currentMonth;
  const owner = url.searchParams.get("tps") || undefined;
  const scopeTeams = teams.filter((t) => ids.includes(t.id));
  const members = teamPeople(ids).filter((p) => !owner || p.id === owner);
  const inPeriod = (date: string, period: string) =>
    period === "ALL" || date.startsWith(period);
  const rowsFor = (scope: string[], period: string, person = owner) =>
    projects.filter(
      (p) =>
        matchProject(p, scope, person) &&
        inPeriod(p.first_activity ?? "", period),
    );
  const rows = rowsFor(ids, month);
  const previous = monthOffset(month, -1);
  const values = kpi(rows);
  const old = kpi(rowsFor(ids, previous));
  const delta = Object.fromEntries(
    Object.keys(values).map((key) => {
      const k = key as keyof ReportKpi;
      return [
        k,
        values[k] === null || old[k] === null ? null : values[k] - old[k],
      ];
    }),
  ) as ReportKpi;
  const trend = (scope: string[]) =>
    Array.from({ length: 6 }, (_, i) => {
      const m = monthOffset(month, i - 5);
      return { month: m, kpi: kpi(rowsFor(scope, m)) };
    });
  const base = monthOffset(month, 0);
  const weeks = [1, 8, 15, 22, 29]
    .filter(
      (d) =>
        d <=
        new Date(Number(base.slice(0, 4)), Number(base.slice(5)), 0).getDate(),
    )
    .map((d) => ({
      start: base + "-" + String(d).padStart(2, "0"),
      end:
        base +
        "-" +
        String(
          Math.min(
            d + 6,
            new Date(
              Number(base.slice(0, 4)),
              Number(base.slice(5)),
              0,
            ).getDate(),
          ),
        ).padStart(2, "0"),
    }));
  const acts = activities.filter(
    (a) =>
      ids.includes(a.tenant.id) &&
      (!owner || a.personnel.id === owner) &&
      inPeriod(a.date, month),
  );
  const certs = certifications.filter(
    (c) =>
      c.tenants.some((t) => ids.includes(t.id)) &&
      (!owner || c.personnel.id === owner) &&
      inPeriod(c.date, month),
  );
  const attention = (p: ProjectDetailView, days: number) => {
    const person =
      p.divisions.find(
        (d) => ids.includes(d.tenant.id) && (!owner || d.owner.id === owner),
      )?.owner ?? p.owner;
    return {
      id: p.id,
      customer_name: p.customer.name,
      owner_id: person.id,
      owner_short_name: person.short_name,
      days,
    };
  };
  const staleRows = projects.filter(
    (p) => matchProject(p, ids, owner) && p.is_stale,
  );
  const pocRows = projects.filter(
    (p) => matchProject(p, ids, owner) && p.is_poc_too_long,
  );
  const byDivision = (["tps", "ps"] as TenantDivision[])
    .map((division) => {
      const group = scopeTeams.filter((t) => t.division === division);
      const groupIds = group.map((t) => t.id);
      return {
        division,
        tenants: group,
        members: teamPeople(groupIds).filter((p) => !owner || p.id === owner)
          .length,
        stale: staleRows.filter((p) => matchProject(p, groupIds, owner)).length,
        kpi: kpi(rowsFor(groupIds, month)),
        trend: trend(groupIds),
      };
    })
    .filter((d) => d.tenants.length > 0);
  return {
    month,
    previous_month: month === "ALL" ? null : previous,
    kpi: values,
    kpi_delta: month === "ALL" ? null : delta,
    trend: trend(ids),
    funnel: STAGES.map((s) => ({
      stage: s.key,
      label: s.label,
      count: stages(rows)[s.key],
    })),
    by_tenant:
      ids.length > 1
        ? scopeTeams.map((tenant) => ({
            tenant,
            kpi: kpi(rowsFor([tenant.id], month)),
          }))
        : null,
    by_division: byDivision.length > 1 ? byDivision : null,
    breakdown: {
      rows: scopeTeams.flatMap((tenant) =>
        members
          .filter((p) => p.memberships.some((m) => m.tenant.id === tenant.id))
          .map((p) => {
            const own = rowsFor([tenant.id], month, p.id);
            return {
              personnel: { ...p, active_member: true },
              tenant,
              projects_handled: own.length,
              stages: stages(own),
            };
          }),
      ),
      total: {
        personnel: totalPerson,
        projects_handled: rows.length,
        stages: stages(rows),
      },
    },
    productivity: {
      weeks,
      series: members.map((p) => ({
        personnel_id: p.id,
        short_name: p.short_name,
        counts: weeks.map(
          (w) =>
            acts.filter(
              (a) =>
                a.personnel.id === p.id && a.date >= w.start && a.date <= w.end,
            ).length,
        ),
      })),
    },
    cert_recap: {
      rows: members.map((p) => ({
        ...certCounts(
          p,
          certs.filter((c) => c.personnel.id === p.id),
        ),
        tenants: scopeTeams.filter((t) =>
          p.memberships.some((m) => m.tenant.id === t.id),
        ),
      })),
      total: certCounts(totalPerson, certs),
    },
    attention: {
      stale: staleRows
        .sort((a, b) => b.days_since_update - a.days_since_update)
        .slice(0, 12)
        .map((p) => attention(p, p.days_since_update)),
      poc_too_long: pocRows
        .slice(0, 10)
        .map((p) => attention(p, p.aging_poc ?? 0)),
      expiring_certs: certifications
        .filter(
          (c) =>
            c.expiry_status === "expiring" &&
            c.tenants.some((t) => ids.includes(t.id)) &&
            (!owner || c.personnel.id === owner),
        )
        .slice(0, 10)
        .map((c) => ({
          id: c.id,
          name: c.name,
          personnel_short_name: c.personnel.short_name,
          expiry: c.expiry ?? today,
        })),
    },
  };
}
function matchesOwners(
  p: ProjectView,
  tps?: string | null,
  ps?: string | null,
) {
  return (
    (!tps ||
      p.divisions.some((d) => d.division === "tps" && d.owner.id === tps)) &&
    (!ps || p.divisions.some((d) => d.division === "ps" && d.owner.id === ps))
  );
}
function matchesReport(p: (typeof projects)[number], filter: string) {
  const [month, key] = filter.split(":");
  const stages = p.stages.filter(
    (s) => month === "ALL" || s.date.startsWith(month!),
  );
  if (
    month !== "ALL" &&
    !stages.length &&
    !new Date(p.created_at + 7 * 3600000).toISOString().startsWith(month!)
  )
    return false;
  if (key === "projects_handled") return true;
  if (key === "bundle") return p.products.length >= 2;
  if (key === "pipeline_count") return !p.is_closed;
  return stages.some((s) =>
    key === "win_rate"
      ? s.stage === "close_won" || s.stage === "close_lost"
      : s.stage === key,
  );
}
function filteredProjects(url: URL, ids: string[]) {
  const q = url.searchParams;
  const owner = q.get("tps") || undefined;
  const brand = products.find(
    (product) => product.id === q.get("product"),
  )?.brand_key;
  return projects.filter(
    (p) =>
      matchProject(p, ids) &&
      (!owner || p.divisions.some((d) => d.owner.id === owner)) &&
      matchesOwners(p, q.get("tps_owner"), q.get("ps_owner")) &&
      (!q.get("shared") || p.divisions.length > 1) &&
      (!q.get("team") ||
        p.divisions.some(
          (d) => ids.includes(d.tenant.id) && d.division === q.get("team"),
        )) &&
      (!q.get("q") ||
        p.customer.name.toLowerCase().includes(q.get("q")!.toLowerCase()) ||
        (p.project_name ?? "")
          .toLowerCase()
          .includes(q.get("q")!.toLowerCase())) &&
      (!q.get("product") ||
        (brand &&
          p.products.some(
            (product) => product.name.toLowerCase() === brand,
          ))) &&
      (!q.get("division") || p.sales_division?.id === q.get("division")) &&
      (!q.get("stage") || p.current_stage === q.get("stage")) &&
      (!q.get("funnel_status") || p.funnel_status === q.get("funnel_status")) &&
      (!q.get("report_filter") || matchesReport(p, q.get("report_filter")!)) &&
      (!q.get("poc_quarter") ||
        (p.poc_result &&
          dealQuarter(
            p.poc_end ??
              p.stages.find((_, i) => p.stages[i - 1]?.stage === "poc")?.date ??
              null,
          ) === q.get("poc_quarter"))) &&
      (!q.get("closed_quarter") ||
        dealQuarter(p.closed_on) === q.get("closed_quarter")) &&
      (!q.get("target_quarter") ||
        dealQuarter(p.target_close_month) === q.get("target_quarter")) &&
      (q.get("status") !== "open" || !p.is_closed) &&
      (q.get("status") !== "closed" || p.is_closed) &&
      (q.get("status") !== "needs_update" || p.is_stale),
  );
}
function projectList(url: URL, ids: string[]) {
  const q = url.searchParams;
  const items = filteredProjects(url, ids);
  const sort = q.get("sort");
  items.sort((a, b) => {
    if (sort === "customer_asc")
      return a.customer.name.localeCompare(b.customer.name);
    if (sort === "stale_desc") return b.days_since_update - a.days_since_update;
    if (sort === "created_desc") return b.created_at - a.created_at;
    if (sort === "deal_value_idr_desc" || sort === "deal_value_usd_desc") {
      const currency = sort === "deal_value_idr_desc" ? "IDR" : "USD";
      return (
        (b.deal_currency === currency ? b.deal_value : 0) -
        (a.deal_currency === currency ? a.deal_value : 0)
      );
    }
    return b.updated_at - a.updated_at;
  });
  const page = Math.max(1, Number(q.get("page")) || 1);
  const page_size = Math.min(
    100,
    Math.max(1, Number(q.get("page_size")) || 50),
  );
  return {
    items: items.slice((page - 1) * page_size, page * page_size),
    total: items.length,
    page,
    page_size,
  };
}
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
  const q = url.searchParams;
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  const headerIds = headers
    .get(TENANT_HEADER)
    ?.split(",")
    .filter((id) => allIds.includes(id));
  const ids = headerIds?.length ? headerIds : selected;
  // Team selection is the only allowed mutation; it affects demo state in this tab only.
  if (p === "/api/me/tenant-selection" && method === "PUT") {
    const body = init?.body
      ? JSON.parse(String(init.body))
      : input instanceof Request
        ? await input.json()
        : {};
    const next = Array.isArray(body.tenant_ids)
      ? allIds.filter((id) => body.tenant_ids.includes(id))
      : [];
    if (!next.length)
      return Response.json(
        { error: { message: "Choose at least one team." } },
        { status: 400 },
      );
    selected = next;
    return Response.json({ selected });
  }
  if (/^\/api\/projects\/[^/]+\/suggestions/.test(p)) {
    const item = projects.find(
      (x) => x.id === p.split("/")[3] && matchProject(x, ids),
    );
    return Response.json(suggestionsFor(item, method === "PUT"));
  }
  const sent = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  const filters = { ...Object.fromEntries(q), ...sent };
  const steps = nextStepsFixture(p, method, ids, filters, sent);
  if (steps) return steps;
  if (method !== "GET")
    return Response.json(
      { error: { message: "UI preview is read-only." } },
      { status: 403 },
    );
  if (p === "/api/me")
    return Response.json({ ...me, tenants: { access, selected } });
  if (p === "/api/me/profile") return Response.json(admin);
  if (p === "/api/customers") {
    const term = (q.get("q") ?? "").toLowerCase();
    const customers = new Map(
      projects.map(({ customer }) => [customer.id, customer]),
    );
    return Response.json(
      [...customers.values()]
        .filter((customer) => customer.name.toLowerCase().includes(term))
        .map((customer) => ({
          ...customer,
          normalized_name: customer.name.toLowerCase(),
          created_at: 0,
          updated_at: 0,
        })),
    );
  }
  if (p === "/api/sales-people") {
    const term = (q.get("q") ?? "").toLowerCase();
    return Response.json(
      salesDivisions
        .filter(
          (division) =>
            !q.get("division_id") || division.id === q.get("division_id"),
        )
        .map((division) => ({
          id: `${division.id}-person`,
          name: `Sales ${division.code}`,
          normalized_name: `sales ${division.code.toLowerCase()}`,
          division,
          created_at: 0,
          updated_at: 0,
        }))
        .filter((person) => person.normalized_name.includes(term)),
    );
  }
  if (p === "/api/tenants")
    return Response.json(
      access.map((team) => ({
        id: team.id,
        name: team.name,
        division: team.division,
        status: "active",
        archived_at: null,
        active_member_count: directory.filter((person) =>
          person.memberships.some((m) => m.tenant.id === team.id && m.active),
        ).length,
      })),
    );
  const tenantMembers = p.match(/^\/api\/tenants\/([^/]+)\/members$/);
  if (tenantMembers)
    return Response.json(
      directory.flatMap((person) => {
        const membership = person.memberships.find(
          (m) => m.tenant.id === tenantMembers[1],
        );
        if (!membership) return [];
        const held = person.products.filter(
          (product) => product.tenant.id === tenantMembers[1],
        );
        return [
          {
            personnel: {
              id: person.id,
              email: person.email,
              full_name: person.full_name,
              short_name: person.short_name,
              role: person.role,
              active: person.active,
            },
            active: membership.active,
            is_tenant_admin: membership.is_tenant_admin,
            product_ids: held.map((product) => product.id),
            products: held,
            created_at: person.created_at,
            updated_at: person.updated_at,
          },
        ];
      }),
    );
  if (p === "/api/ai-providers")
    return Response.json({
      providers: [],
      builtin: { configured: false, model: null, fallback: true },
    });
  if (p === "/api/settings/system")
    return Response.json({
      checkedAt: Date.now(),
      googleConfigured: true,
      postgres: true,
      backup: { state: "none", last: null },
      datadog: {
        reachable: true,
        lastFailure: null,
        url: "https://app.datadoghq.com/apm/services",
      },
    });
  if (p === "/api/settings/integration-audit") {
    const service = q.get("service") ?? "all";
    const entries = [
      {
        id: "audit-1",
        service: "ai",
        actor: "Admin Demo",
        action: "test_connection",
        ok: false,
        at: now.getTime() - 600000,
        provider: "Provider Demo",
      },
      {
        id: "audit-2",
        service: "whatsapp",
        actor: "Admin Demo",
        action: "map",
        ok: null,
        at: now.getTime() - 3600000,
        provider: null,
      },
      {
        id: "audit-3",
        service: "smtp",
        actor: "Admin Demo",
        action: "send_test",
        ok: true,
        at: now.getTime() - 86400000,
        provider: null,
      },
    ];
    return Response.json({
      entries: entries.filter(
        (entry) => service === "all" || entry.service === service,
      ),
      more: false,
    });
  }
  if (p === "/api/settings/ai-usage")
    return Response.json({
      month: q.get("month") ?? currentMonth,
      rows: [],
      total: { turns: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 },
    });
  if (p === "/api/saved-views") return Response.json({ items: [] });
  const notification = notificationFixture(p, q);
  if (notification) return Response.json(notification);
  if (p === "/api/google-import/batches") return Response.json({ items: [] });
  if (p === "/api/intelligence/whatsapp")
    return Response.json({
      available: true,
      live: false,
      connections: ids.slice(0, 1).map((tenant_id) => ({
        tenant_id,
        status: "enabled",
        mode: "shadow",
        interval_minutes: 20,
        window_minutes: 30,
        queued: 0,
        failed: 0,
        last_event_at: now.getTime() - 3600000,
        groups: ids.flatMap((team) => {
          const project = projects.find(
            (x) => x.tenant.id === team && !x.is_closed,
          );
          return project
            ? [
                {
                  tenant_id: team,
                  group_id: "demo-" + team + "@g.us",
                  project_id: project.id,
                  enabled: true,
                  owner_id: project.owner.id,
                  routines: [],
                },
              ]
            : [];
        }),
      })),
    });
  if (p === "/api/intelligence") {
    const examples = [
      [
        "whatsapp",
        "action",
        "Kirim revisi ruang lingkup uji coba ke tim teknis.",
        "pending",
      ],
      [
        "gmail",
        "blocker",
        "Akses ke lingkungan uji masih menunggu persetujuan tim IT.",
        "pending",
      ],
      [
        "calendar",
        "milestone",
        "Jadwal presentasi hasil uji coba sudah dikonfirmasi.",
        "pending",
      ],
      [
        "manual",
        "decision",
        "Tim menyetujui pelaksanaan migrasi secara bertahap.",
        "applied",
      ],
    ];
    const options = teams
      .filter((t) => ids.includes(t.id))
      .flatMap((t) =>
        projects
          .filter((x) => x.tenant.id === t.id && !x.is_closed)
          .slice(0, examples.length)
          .map((x) => ({
            id: x.id,
            tenant_id: t.id,
            label: x.project_name
              ? x.customer.name + " (" + x.project_name + ")"
              : x.customer.name,
            can_edit: true,
          })),
      );
    const proposals = options
      .map((project, i) => {
        const [source, kind, summary, status] = examples[i % examples.length];
        const created_at = now.getTime() - (i + 1) * 3600000;
        const current = {
          funnel_revision: 1,
          funnel_status: "open",
          current_stage: null,
        };
        return {
          id: "demo-" + project.id,
          project_id: project.id,
          tenant_id: project.tenant_id,
          source,
          kind,
          summary,
          status,
          version: 1,
          created_at,
          current,
          baseline: current,
          automatic: false,
          approved_at: status === "applied" ? created_at + 60000 : null,
          evidence:
            source === "manual"
              ? []
              : [
                  {
                    event_id: "event-" + project.id,
                    revision: 1,
                    body: summary,
                    sender: "Tim Demo",
                    occurred_at: created_at - 60000,
                    ingested_at: created_at,
                  },
                ],
        };
      })
      .filter(
        (x) => !q.get("project_id") || x.project_id === q.get("project_id"),
      );
    const status = q.get("status") || "all";
    const items = proposals.filter(
      (x) =>
        (status === "all" ||
          (status === "active"
            ? x.status === "pending"
            : x.status === status)) &&
        (!q.get("source") ||
          q.get("source") === "all" ||
          x.source === q.get("source")) &&
        (!q.get("kind") || q.get("kind") === "all" || x.kind === q.get("kind")),
    );
    return Response.json({
      projects: options,
      items,
      records: [],
      has_more: false,
      pending_count: proposals.filter((x) => x.status === "pending").length,
    });
  }
  if (p === "/api/google/status") return Response.json({ status: "connected" });
  if (p === "/api/reports/summary") return Response.json(report(url, ids));
  if (p === "/api/targets")
    return Response.json({
      items: targets(Number(q.get("year"))),
      usd_idr_rate: 16_000,
    });
  if (p === "/api/kpis") return Response.json(kpis(Number(q.get("year")), now));
  if (p === "/api/reports/monthly-won")
    return Response.json({ year: Number(q.get("year")), items: [] });
  // On dashboards "division" means PS/TPS, not the sales division filter of /projects.
  if (
    p === "/api/reports/commercial" ||
    p === "/api/reports/technical" ||
    p === "/api/reports/insights"
  ) {
    const division = q.get("division");
    const owner = q.get("owner") || undefined;
    const selectedTeams = division
      ? teams
          .filter((team) => team.division === division && ids.includes(team.id))
          .map((team) => team.id)
      : ids;
    const deals = projects.filter((project) =>
      matchProject(project, selectedTeams, owner),
    );
    if (p === "/api/reports/commercial")
      return Response.json(commercial(q, deals));
    if (p === "/api/reports/technical")
      return Response.json(technical(q, deals));
    return Response.json(insights(q, deals, targets(Number(q.get("year")))));
  }
  if (p === "/api/renewals" || p.startsWith("/api/renewals/"))
    return previewRenewals(projects, ids, url);
  if (p === "/api/projects/summary")
    return Response.json(funnelSummary(filteredProjects(url, ids)));
  if (p === "/api/projects/participants") {
    const options = new Map();
    for (const project of projects) {
      if (!matchProject(project, ids)) continue;
      for (const { division, owner } of project.divisions) {
        options.set(`${division}:${owner.id}`, {
          division,
          id: owner.id,
          short_name: owner.short_name,
        });
      }
    }
    return Response.json(
      [...options.values()].sort((a, b) =>
        a.short_name.localeCompare(b.short_name),
      ),
    );
  }
  if (p === "/api/projects") return Response.json(projectList(url, ids));
  if (p === "/api/projects/partner-options") {
    const origin = teams.find((t) => t.id === q.get("tenant_id"));
    const brands = (q.get("product_ids") ?? "")
      .split(",")
      .map((id) => products.find((p) => p.id === id)?.brand_key);
    return Response.json(
      teams
        .filter(
          (t) =>
            t.division !== origin?.division &&
            brands.every((brand) =>
              products.some(
                (p) => p.tenant.id === t.id && p.brand_key === brand,
              ),
            ),
        )
        .flatMap((t) =>
          staff
            .filter(
              (p) =>
                p.active &&
                p.role === "staff" &&
                p.memberships.some((m) => m.active && m.tenant.id === t.id) &&
                brands.every((brand) =>
                  products.some(
                    (product) =>
                      product.active &&
                      product.tenant.id === t.id &&
                      product.brand_key === brand &&
                      p.product_ids.includes(product.id),
                  ),
                ) &&
                p.id !== q.get("owner_id"),
            )
            .map((p) => ({
              tenant_id: t.id,
              tenant_name: t.name,
              owner_id: p.id,
              full_name: p.full_name,
              division: t.division,
            })),
        ),
    );
  }
  if (p === "/api/projects/link-candidates") return Response.json([]);
  const projectCollection = p.match(
    /^\/api\/projects\/([^/]+)\/(history|comments|attachments)$/,
  );
  if (projectCollection) {
    const item = projects.find(
      (project) =>
        project.id === projectCollection[1] && matchProject(project, ids),
    );
    return item
      ? Response.json({ items: [] })
      : Response.json(
          { error: { message: "Project not found." } },
          { status: 404 },
        );
  }
  if (p.startsWith("/api/projects/")) {
    const item = projects.find(
      (x) => x.id === p.split("/").pop() && matchProject(x, ids),
    );
    return item
      ? Response.json(item)
      : Response.json(
          { error: { message: "Project not found." } },
          { status: 404 },
        );
  }
  if (p === "/api/personnel") {
    const scope =
      q.get("scope") === "all"
        ? allIds
        : q.get("tenant_id")
          ? [q.get("tenant_id")!]
          : ids;
    return Response.json(
      directory.filter((person) =>
        person.memberships.some((m) => scope.includes(m.tenant.id)),
      ),
    );
  }
  if (p === "/api/products")
    return Response.json(
      products.filter((x) =>
        q.get("tenant_id")
          ? x.tenant.id === q.get("tenant_id")
          : ids.includes(x.tenant.id),
      ),
    );
  if (p === "/api/divisions") return Response.json(salesDivisions);
  if (p === "/api/activity-types") return Response.json(activityTypes);
  const searchTerm = q.get("q")?.trim().toLowerCase();
  const limit = Math.min(200, Math.max(1, Number(q.get("limit")) || 200));
  if (p === "/api/activities") {
    const offset = Number(q.get("offset")) || 0;
    const matches = activities
      .filter(
        (a) =>
          ids.includes(a.tenant.id) &&
          (!searchTerm ||
            [
              a.summary,
              a.type.name,
              a.personnel.full_name,
              a.personnel.short_name,
              a.project_name,
            ]
              .join(" ")
              .toLowerCase()
              .includes(searchTerm)) &&
          (!q.get("project_id") || a.project_id === q.get("project_id")) &&
          (!q.get("tps") || a.personnel.id === q.get("tps")) &&
          (!q.get("type") || a.type.id === q.get("type")) &&
          (!q.get("from") || a.date >= q.get("from")!) &&
          (!q.get("to") || a.date <= q.get("to")!),
      )
      .sort((a, b) => b.date.localeCompare(a.date));
    return Response.json({
      items: matches.slice(offset, offset + limit),
      has_more: matches.length > offset + limit,
    });
  }
  if (p === "/api/certifications") {
    const offset = Number(q.get("offset")) || 0;
    const items = certifications.filter(
      (c) =>
        c.tenants.some((t) => ids.includes(t.id)) &&
        (!searchTerm ||
          [
            c.name,
            c.issuer,
            c.product?.name,
            c.personnel.full_name,
            c.personnel.short_name,
          ]
            .join(" ")
            .toLowerCase()
            .includes(searchTerm)) &&
        (!q.get("tps") || c.personnel.id === q.get("tps")) &&
        (!q.get("kind") || c.kind === q.get("kind")) &&
        (!q.get("status") || c.status === q.get("status")) &&
        (!q.get("issuer") || c.issuer === q.get("issuer")) &&
        (!q.get("expiry") || c.expiry_status === q.get("expiry")),
    );
    return Response.json({
      items: items.slice(offset, offset + limit),
      has_more: items.length > offset + limit,
    });
  }
  if (p === "/api/certifications/issuers")
    return Response.json(["Example Academy"]);
  if (p === "/api/suggestions") return Response.json([]);
  if (p === "/api/suggestions/implemented") return Response.json([]);
  if (p === "/api/settings/public" || p === "/api/settings")
    return Response.json({
      stale_days: 14,
      poc_warn_days: 21,
      ai_model: null,
      ai_daily_limit: AI_DAILY_LIMIT_DEFAULT,
      ai_zdr_only: true,
    });
  return Response.json(
    { error: { message: "This endpoint is not included in the UI preview." } },
    { status: 501 },
  );
};
const badge = document.createElement("div");
badge.textContent = "UI PREVIEW (READ ONLY) WITH SYNTHETIC DATA";
badge.setAttribute("role", "status");
badge.style.cssText =
  "text-align:center;padding:5px 10px;background:#172554;color:white;font:11px system-ui;pointer-events:none";
document.body.prepend(badge);
