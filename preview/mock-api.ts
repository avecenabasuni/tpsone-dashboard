// Synthetic fixtures for the standalone UI preview. Never imported by production.

import type { DraftFields, IntelligenceView, ProjectRecord, Proposal, WhatsAppConnection } from "../shared/schemas/intelligence";
import { bantPocDecision, bantPriority } from "../shared/bant";
import { expiryStatus } from "../shared/expiry";
import { initialStatus, isClosedFunnelStatus, stageKeysForStatus, statusOfStage } from "../shared/funnel-status";
import { deriveStageState, STAGES, type StageKey } from "../shared/stages";
import { TENANT_HEADER, type TenantDivision } from "../shared/tenant";
import type {
  ActivityTypeView,
  AiProviderView, ProductTargetView, InsightsResponse, MoneyPair, SavedViewView, ProjectCommentView, ProjectHistoryEntry, ProjectAttachmentView, ImportBatchDetail,
  CustomerView,
  SalesPersonView,
  SuggestionView,
  TenantView,
  SettingsView,
  ActivityView,
  CertificationView,
  DivisionView,
  MeResponse,
  PersonnelView,
  ProductView,
  ProjectDetailView,
  ProjectView,
  ReportCertCounts,
  ReportKpi,
  ReportSummary,
  TenantAccessView,
} from "../shared/types";

const teams: TenantAccessView[] = [
  "TPS 1", "TPS 2", "PS 1", "PS 2", "PS 3", "PS 4",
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
const archived = new Set<string>();
const allIds = teams.map((team) => team.id);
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
const names = [
  "Raka", "Nadia", "Dimas", "Sinta", "Reno", "Maya",
  "Arif", "Tara", "Fajar", "Lina", "Rian", "Nina",
  "Bayu", "Dara", "Aldi", "Rani", "Rafi", "Dina",
  "Bima", "Citra", "Rizky", "Ayu", "Doni", "Nara",
];
const staff = teams.flatMap((team, i) =>
  names.slice(i * 4, i * 4 + 4).map((name, j) =>
    member("demo-person-" + i + "-" + j, name, [team], "staff"),
  ),
);
const people = [admin, ...staff];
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
    projectIntelligence: true,
  },
  tenants: { access: teams, selected },
  org: { subordinate_ids: staff.map((p) => p.id) },
};
const teamPeople = (ids: string[]) =>
  people.filter((p) => p.memberships.some((m) => m.active && ids.includes(m.tenant.id)));
const matchProject = (p: ProjectView, ids: string[], owner?: string) =>
  p.divisions.some((d) =>
    ids.includes(d.tenant.id) && (!owner || d.owner.id === owner),
  );
const sectors = [
  "Banking", "Energy", "Retail", "Logistics", "Healthcare",
  "Manufacturing", "Telecom", "Education", "Insurance", "Technology",
];
const projects: ProjectDetailView[] = months.flatMap((month, mi) =>
  teams.flatMap((tenant, ti) =>
    Array.from({ length: 14 + ti * 2 + (mi % 3) * 2 }, (_, j) => {
      const id = "demo-project-" + mi + "-" + ti + "-" + j;
      const owner = j % 7 === 0 ? admin : staff[ti * 4 + j % 4];
      const stage = STAGES[(j * 3 + ti + mi) % STAGES.length].key;
      const status = j % 17 === 16 ? "dropped" : statusOfStage(stage);
      const closed = isClosedFunnelStatus(status);
      const date = day(month, 2 + (j * 5 + ti) % 25);
      const last = day(month, 5 + (j * 7 + ti) % 24);
      const aging = elapsed(last);
      const held = products.filter((p) => p.tenant.id === tenant.id);
      const chosen = j % 5 === 0 ? held.slice(0, 2) : [held[j % held.length]];
      const sales = salesDivisions[(ti + j) % salesDivisions.length];
      const score = (j % 4 + 1) * 25;
      const partner = teams[2 + (j % 4)];
      const shared = ti < 2 && j % 7 === 0;
      const stageKeys: StageKey[] = [
        ...STAGES.filter((s) =>
          s.order < STAGES.find((v) => v.key === stage)!.order &&
          s.group !== "final",
        ).map((s) => s.key),
        stage,
      ];
      return {
        id,
        tenant,
        customer: {
          id: "demo-customer-" + ti + "-" + j,
          name: "Example " + sectors[(j + ti) % sectors.length] + " " +
            String(ti * 30 + j + 1).padStart(3, "0"),
        },
        owner,
        sales_person: { id: sales.id + "-person", name: "Sales " + sales.code },
        sales_division: sales,
        products: chosen,
        product_ids: chosen.map((p) => p.id),
        is_bundle: chosen.length > 1,
        deal_value: j % 6 === 0 ? 8000 + j * 950 : 90000000 + (j + 1) * (ti + 2) * 17000000,
        deal_currency: j % 6 === 0 ? "USD" : "IDR",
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
        deal_type: j % 3 === 0 ? "renewal" : "new",
        target_close_month: monthOffset(month, j % 3),
        distributor: ["Example Distribution", "Demo Partner", "Sample Solutions"][j % 3],
        deal_reg: "DEMO-" + ti + "-" + j,
        divisions: [
          { tenant, division: tenant.division, owner, is_origin: true, can_leave: false },
          ...(shared ? [{
            tenant: partner,
            division: partner.division,
            owner: staff[(2 + j % 4) * 4],
            is_origin: false,
            can_leave: !closed,
          }] : []),
        ],
        first_activity: date < last ? date : last,
        last_update: last,
        days_since_update: aging,
        closed_on: closed ? last : null,
        aging_card: elapsed(date),
        aging_poc: stage === "poc" ? elapsed(date) : null,
        is_stale: !closed && aging > 14,
        is_poc_too_long: !closed && stage === "poc" && elapsed(date) > 21,
        can_edit: true,
        can_delete: true,
        created_at: stamp(date),
        updated_at: stamp(last),
        stages: stageKeys.map((key, i) => ({
          id: id + "-stage-" + i, stage: key, date: last,
        })),
      };
    }),
  ),
);
const activityTypes: ActivityTypeView[] = [
  "Customer meeting", "Demo", "POC", "Technical discussion", "Training",
].map((name, i) => ({
  id: "demo-type-" + i, name, normalized_name: name.toLowerCase(),
}));
const activities: ActivityView[] = months.flatMap((month, mi) =>
  teams.flatMap((tenant, ti) =>
    Array.from({ length: 24 + ti * 4 }, (_, j) => {
      const type = activityTypes[(j + mi) % activityTypes.length];
      const date = day(month, 1 + (j * 3 + ti) % 28);
      return {
        id: "demo-activity-" + mi + "-" + ti + "-" + j,
        personnel: j % 8 === 0 ? admin : staff[ti * 4 + j % 4],
        type,
        tenant,
        date,
        summary: type.name + " for synthetic " + sectors[j % sectors.length] + " project",
        source: "manual",
        evidence: [],
        can_edit: true,
        created_at: stamp(date),
        updated_at: stamp(date),
      };
    }),
  ),
);
const certifications: CertificationView[] = teams.flatMap((tenant, ti) =>
  Array.from({ length: 10 + ti }, (_, j) => {
    const date = day(months[3 + j % 3], 3 + j);
    const expiry = j % 2 === 0 ? day(monthOffset(currentMonth, j % 3), 25) : null;
    const product = products.filter((p) => p.tenant.id === tenant.id)[j % 3];
    return {
      id: "demo-cert-" + ti + "-" + j,
      personnel: j % 7 === 0 ? admin : staff[ti * 4 + j % 4],
      issuer: "Example Academy",
      product,
      name: product.name + (j % 2 === 0 ? " Associate" : " Workshop"),
      kind: j % 2 === 0 ? "certification" : "training",
      status: j % 2 === 0 ? "pass" : j % 3 === 0 ? "ongoing" : "done",
      date,
      expiry,
      expiry_status: expiryStatus(expiry, today),
      can_edit: true,
      tenants: [tenant],
      created_at: stamp(date),
      updated_at: stamp(date),
    };
  }),
);
function kpi(rows: ProjectDetailView[]): ReportKpi {
  const open = rows.filter((p) => !p.is_closed);
  const won = rows.filter((p) => p.funnel_status === "won").length;
  const lost = rows.filter((p) => p.funnel_status === "lost").length;
  return {
    projects_handled: rows.length,
    close_won: won,
    close_lost: lost,
    poc: rows.filter((p) => p.stages.some((s) => s.stage === "poc")).length,
    bundle: rows.filter((p) => p.is_bundle).length,
    pipeline_count: open.length,
    pipeline_value_idr: open.filter((p) => p.deal_currency === "IDR")
      .reduce((sum, p) => sum + p.deal_value, 0),
    pipeline_value_usd: open.filter((p) => p.deal_currency === "USD")
      .reduce((sum, p) => sum + p.deal_value, 0),
    win_rate: won + lost ? won / (won + lost) : null,
  };
}
function stages(rows: ProjectDetailView[]): Record<StageKey, number> {
  return Object.fromEntries(STAGES.map((s) => [
    s.key, rows.filter((p) => p.stages.some((v) => v.stage === s.key)).length,
  ])) as Record<StageKey, number>;
}
const totalPerson = { id: "total", short_name: "Total", full_name: "Total", active: true };
function certCounts(personnel: ReportCertCounts["personnel"], rows: CertificationView[]): ReportCertCounts {
  const count = (kind: string, status?: string) => rows.filter(
    (c) => c.kind === kind && (!status || c.status === status),
  ).length;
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
  const requestedMonth = url.searchParams.get("month");
  const month = requestedMonth === "ALL" || (requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth)) ? requestedMonth : currentMonth;
  const owner = url.searchParams.get("tps") || undefined;
  const scopeTeams = teams.filter((t) => ids.includes(t.id));
  const members = teamPeople(ids).filter((p) => !owner || p.id === owner);
  const inPeriod = (date: string, period: string) =>
    period === "ALL" || typeof date === "string" && date.startsWith(period);
  const rowsFor = (scope: string[], period: string, person = owner) =>
    projects.filter((p) =>
      matchProject(p, scope, person) && inPeriod(p.first_activity ?? "", period),
    );
  const rows = rowsFor(ids, month);
  const previous = monthOffset(month, -1);
  const values = kpi(rows);
  const old = kpi(rowsFor(ids, previous));
  const delta = Object.fromEntries(Object.keys(values).map((key) => {
    const k = key as keyof ReportKpi;
    return [k, values[k] === null || old[k] === null ? null : values[k] - old[k]];
  })) as ReportKpi;
  const trend = (scope: string[]) =>
    Array.from({ length: 6 }, (_, i) => {
      const m = monthOffset(month, i - 5);
      return { month: m, kpi: kpi(rowsFor(scope, m)) };
    });
  const base = monthOffset(month, 0);
  const weeks = [1, 8, 15, 22, 29].filter((d) =>
    d <= new Date(Number(base.slice(0,4)), Number(base.slice(5)), 0).getDate(),
  ).map((d) => ({
    start: base + "-" + String(d).padStart(2, "0"),
    end: base + "-" + String(Math.min(d + 6, new Date(Number(base.slice(0,4)), Number(base.slice(5)), 0).getDate())).padStart(2, "0"),
  }));
  const acts = activities.filter((a) =>
    ids.includes(a.tenant.id) && (!owner || a.personnel.id === owner) && inPeriod(a.date, month),
  );
  const certs = certifications.filter((c) =>
    c.tenants.some((t) => ids.includes(t.id)) && (!owner || c.personnel.id === owner) && inPeriod(c.date, month),
  );
  const attention = (p: ProjectDetailView, days: number) => {
    const person = p.divisions.find((d) =>
      ids.includes(d.tenant.id) && (!owner || d.owner.id === owner),
    )?.owner ?? p.owner;
    return { id: p.id, customer_name: p.customer.name, owner_id: person.id, owner_short_name: person.short_name, days };
  };
  const staleRows = projects.filter((p) => matchProject(p, ids, owner) && p.is_stale);
  const pocRows = projects.filter((p) => matchProject(p, ids, owner) && p.is_poc_too_long);
  const byDivision = (["tps", "ps"] as TenantDivision[]).map((division) => {
    const group = scopeTeams.filter((t) => t.division === division);
    const groupIds = group.map((t) => t.id);
    return {
      division,
      tenants: group,
      members: teamPeople(groupIds).filter((p) => !owner || p.id === owner).length,
      stale: staleRows.filter((p) => matchProject(p, groupIds, owner)).length,
      kpi: kpi(rowsFor(groupIds, month)),
      trend: trend(groupIds),
    };
  }).filter((d) => d.tenants.length > 0);
  return {
    month,
    previous_month: month === "ALL" ? null : previous,
    kpi: values,
    kpi_delta: month === "ALL" ? null : delta,
    trend: trend(ids),
    funnel: STAGES.map((s) => ({ stage: s.key, label: s.label, count: stages(rows)[s.key] })),
    by_tenant: ids.length > 1 ? scopeTeams.map((tenant) => ({
      tenant, kpi: kpi(rowsFor([tenant.id], month)),
    })) : null,
    by_division: byDivision.length > 1 ? byDivision : null,
    breakdown: {
      rows: scopeTeams.flatMap((tenant) =>
        members.filter((p) => p.memberships.some((m) => m.tenant.id === tenant.id))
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
      total: { personnel: totalPerson, projects_handled: rows.length, stages: stages(rows) },
    },
    productivity: {
      weeks,
      series: members.map((p) => ({
        personnel_id: p.id,
        short_name: p.short_name,
        counts: weeks.map((w) => acts.filter((a) =>
          a.personnel.id === p.id && a.date >= w.start && a.date <= w.end,
        ).length),
      })),
    },
    cert_recap: {
      rows: members.map((p) => ({
        ...certCounts(p, certs.filter((c) => c.personnel.id === p.id)),
        tenants: scopeTeams.filter((t) => p.memberships.some((m) => m.tenant.id === t.id)),
      })),
      total: certCounts(totalPerson, certs),
    },
    attention: {
      stale: staleRows.sort((a,b) => b.days_since_update-a.days_since_update)
        .slice(0, 12).map((p) => attention(p, p.days_since_update)),
      poc_too_long: pocRows.slice(0, 10).map((p) => attention(p, p.aging_poc ?? 0)),
      expiring_certs: certifications.filter((c) =>
        c.expiry_status === "expiring" && c.tenants.some((t) => ids.includes(t.id)) &&
        (!owner || c.personnel.id === owner),
      ).slice(0, 10).map((c) => ({
        id: c.id, name: c.name, personnel_short_name: c.personnel.short_name,
        expiry: c.expiry ?? today,
      })),
    },
  };
}
function projectList(url: URL, ids: string[]) {
  const q = url.searchParams;
  const owner = q.get("tps") || undefined;
  const items = projects.filter((p) =>
    matchProject(p, ids, owner) &&
    (!q.get("deal_type") || p.deal_type === q.get("deal_type")) &&
    (!q.get("target_quarter") || (p.target_close_month && p.target_close_month.slice(0,4)+"-Q"+Math.ceil(Number(p.target_close_month.slice(5))/3)===q.get("target_quarter"))) &&
    (!q.get("q") || p.customer.name.toLowerCase().includes(q.get("q")!.toLowerCase())) &&
    (!q.get("product") || p.product_ids.includes(q.get("product")!)) &&
    (!q.get("division") || p.sales_division?.id === q.get("division")) &&
    (!q.get("stage") || p.current_stage === q.get("stage")) &&
    (!q.get("funnel_status") || p.funnel_status === q.get("funnel_status")) &&
    (q.get("status") !== "open" || !p.is_closed) &&
    (q.get("status") !== "closed" || p.is_closed) &&
    (q.get("status") !== "needs_update" || p.is_stale),
  );
  const sort = q.get("sort");
  items.sort((a,b) => {
    if (sort === "customer_asc") return a.customer.name.localeCompare(b.customer.name);
    if (sort === "stale_desc") return b.days_since_update - a.days_since_update;
    if (sort === "created_desc") return b.created_at - a.created_at;
    if (sort === "deal_value_idr_desc" || sort === "deal_value_usd_desc") {
      const currency = sort === "deal_value_idr_desc" ? "IDR" : "USD";
      return (b.deal_currency === currency ? b.deal_value : 0) -
        (a.deal_currency === currency ? a.deal_value : 0);
    }
    return b.updated_at - a.updated_at;
  });
  const page = Math.max(1, Number(q.get("page")) || 1);
  const page_size = Math.min(100, Math.max(1, Number(q.get("page_size")) || 50));
  return { items: items.slice((page-1)*page_size,page*page_size), total: items.length, page, page_size };
}

const settings: SettingsView = {
  stale_days: 14, poc_warn_days: 21, ai_model: "preview/demo",
  ai_daily_limit: 25, ai_zdr_only: true,
};
const customers: CustomerView[] = [...new Map(projects.map((p) => [
  p.customer.id, { ...p.customer, normalized_name: p.customer.name.toLowerCase(), created_at: p.created_at, updated_at: p.updated_at },
])).values()];
const salesPeople: SalesPersonView[] = salesDivisions.map((d) => ({
  id: `${d.id}-person`, name: `Sales ${d.code}`, normalized_name: `sales ${d.code.toLowerCase()}`,
  division: d, created_at: 0, updated_at: 0,
}));
const suggestions: SuggestionView[] = [
  { title: "Filter funnel berdasarkan produk", body: "Tambahkan pilihan produk pada funnel untuk mempermudah review.", status: "implemented", implemented_version: "1.4.0" },
  { title: "Ringkasan performa bulanan", body: "Permudah perbandingan tren antar tim.", status: "in_review", implemented_version: null },
  { title: "Export ringkasan pipeline", body: "Usulan dari tim untuk kebutuhan meeting.", status: "new", implemented_version: null },
].map((s, i) => ({
  ...s, status: s.status as SuggestionView["status"], id: `demo-suggestion-${i}`,
  author: staff[i], sender_tenants: [teams[i]], created_at: Date.now() - i * 86400000, updated_at: Date.now(),
}));
type MockThread = { id: string; title: string; created_at: number; updated_at: number; messages: { id: string; role: string; parts: {type: string; text: string}[] }[] };
const threads: MockThread[] = [];
const uid = () => crypto.randomUUID();
const activeTeams = () => teams.filter((t) => !archived.has(t.id));
const syncSelection = () => {
  const ids = activeTeams().map((t) => t.id);
  allIds.splice(0, allIds.length, ...ids);
  selected = selected.filter((id) => ids.includes(id));
  if (!selected.length && ids.length) selected = [ids[0]];
};
function required<T>(value: T | undefined | null, label: string): T {
  if (value == null) throw new Error(`${label} tidak ditemukan.`);
  return value;
}
function getTeam(id?: string) { return required(teams.find((t) => t.id === (id ?? selected[0])), "Tim"); }
function getPerson(id?: string) { return required(people.find((p) => p.id === (id ?? admin.id)), "Personnel"); }
function remove<T extends { id: string }>(list: T[], id: string) {
  const index = list.findIndex((v) => v.id === id);
  if (index < 0) throw new Error("Data tidak ditemukan.");
  list.splice(index, 1);
  return { id };
}
function findById<T extends { id: string }>(list: T[], id: string) {
  return required(list.find((v) => v.id === id), "Data");
}
function tenantView(t: TenantAccessView): TenantView {
  return { id: t.id, name: t.name, division: t.division, status: archived.has(t.id) ? "archived" : "active", archived_at: archived.has(t.id) ? Date.now() : null, active_member_count: teamPeople([t.id]).filter((p) => p.active).length };
}
function tenantMember(person: PersonnelView, tenantId: string) {
  const m = required(person.memberships.find((m) => m.tenant.id === tenantId), "Keanggotaan");
  const held = products.filter((p) => p.tenant.id === tenantId && person.product_ids.includes(p.id));
  return { personnel: person, active: m.active, is_tenant_admin: m.is_tenant_admin, products: held, product_ids: held.map((p) => p.id), created_at: person.created_at, updated_at: person.updated_at };
}
function setProducts(person: PersonnelView, tenantId: string, ids: string[]) {
  const other = person.product_ids.filter((id) => !products.some((p) => p.id === id && p.tenant.id === tenantId));
  person.product_ids = [...new Set([...other, ...ids.filter((id) => products.some((p) => p.id === id && p.tenant.id === tenantId))])];
  person.products = products.filter((p) => person.product_ids.includes(p.id));
  return person;
}
function refreshProject(p: ProjectDetailView) {
  p.bant_total = p.bant_budget + p.bant_authority + p.bant_need + p.bant_timeline;
  p.priority = bantPriority(p.bant_total);
  p.poc_decision = bantPocDecision(p.bant_total);
  p.products = products.filter((item) => p.product_ids.includes(item.id));
  p.is_bundle = p.products.length > 1;
  p.current_stage = deriveStageState(p.stages).current_stage;
  p.is_closed = isClosedFunnelStatus(p.funnel_status);
  p.closed_on = p.is_closed ? p.stages.find((s) => s.stage === "close_won" || s.stage === "close_lost")?.date ?? today : null;
  const dates = p.stages.map((s) => s.date).sort();
  p.first_activity = dates[0] ?? null;
  p.last_update = dates.at(-1) ?? today;
  p.days_since_update = elapsed(p.last_update);
  p.aging_card = elapsed(p.first_activity ?? today);
  p.aging_poc = p.poc_start ? Math.max(0, Math.floor((stamp(p.poc_end ?? today) - stamp(p.poc_start)) / 86400000)) : null;
  p.is_stale = !p.is_closed && p.days_since_update > settings.stale_days;
  p.is_poc_too_long = !p.is_closed && p.poc_end == null && (p.aging_poc ?? 0) > settings.poc_warn_days;
  p.can_edit = true;
  p.can_delete = true;
  for (const d of p.divisions) d.can_leave = !d.is_origin && !p.is_closed;
  p.updated_at = Date.now();
  return p;
}
function updateStages(p: ProjectDetailView, keys: StageKey[], status?: ProjectView["funnel_status"]) {
  p.funnel_status = status ?? initialStatus(keys);
  p.stages = stageKeysForStatus(keys, p.funnel_status).map((key) => p.stages.find((s) => s.stage === key) ?? { id: uid(), stage: key, date: today });
}
type ProjectBody = Partial<Omit<ProjectView, "products" | "owner" | "customer" | "tenant">> & {
  tenant_id?: string; customer_id?: string; owner_id?: string; sales_person_id?: string;
  sales_division_id?: string | null; stage_keys?: StageKey[]; link?: string;
};
function applyProject(p: ProjectDetailView, b: ProjectBody) {
  if (b.customer_id) p.customer = findById(customers, b.customer_id);
  if (b.owner_id) { p.owner = getPerson(b.owner_id); const d = p.divisions.find((v) => v.tenant.id === p.tenant.id); if (d) d.owner = p.owner; }
  if (b.sales_person_id) { const s = findById(salesPeople, b.sales_person_id); p.sales_person = s; p.sales_division = s.division; }
  if (b.sales_division_id !== undefined) p.sales_division = salesDivisions.find((d) => d.id === b.sales_division_id) ?? null;
  for (const key of ["deal_value", "deal_currency", "bant_budget", "bant_authority", "bant_need", "bant_timeline", "poc_start", "poc_end", "poc_result", "notes", "product_ids", "deal_type", "target_close_month", "distributor", "deal_reg"] as const) {
    if (b[key] !== undefined) Object.assign(p, { [key]: b[key] });
  }
  if (b.stage_keys !== undefined || b.funnel_status !== undefined) updateStages(p, b.stage_keys ?? p.stages.map((s) => s.stage), b.funnel_status);
  return refreshProject(p);
}
function newProject(b: ProjectBody, ids: string[]) {
  const tenant = getTeam(b.tenant_id ?? ids[0]);
  const owner = getPerson(b.owner_id);
  const now = Date.now();
  const p: ProjectDetailView = {
    id: uid(), tenant, owner, customer: findById(customers, required(b.customer_id, "Customer")),
    sales_person: null, sales_division: null, products: [], product_ids: [], is_bundle: false,
    deal_value: 0, deal_currency: "IDR", bant_budget: 0, bant_authority: 0, bant_need: 0, bant_timeline: 0,
    bant_total: 0, priority: "low", poc_decision: "reject", poc_start: null, poc_end: null, poc_result: null, notes: null,
    current_stage: null, funnel_status: "above_funnel", is_closed: false,
    deal_type: null, target_close_month: null, distributor: null, deal_reg: null,
    divisions: [{ tenant, division: tenant.division, owner, is_origin: true, can_leave: false }],
    first_activity: null, last_update: today, days_since_update: 0, closed_on: null, aging_card: 0,
    aging_poc: null, is_stale: false, is_poc_too_long: false, can_edit: true, can_delete: true,
    created_at: now, updated_at: now, stages: [],
  };
  const result = applyProject(p, b);
  projects.unshift(result);
  return { ...result, joined: false };
}
function candidates(tenantId: string, customerId: string, productIds: string[]) {
  const tenant = getTeam(tenantId);
  const names = products.filter((p) => productIds.includes(p.id)).map((p) => p.name);
  return projects.filter((p) => !p.is_closed && p.customer.id === customerId &&
    !p.divisions.some((d) => d.division === tenant.division) && p.products.some((x) => names.includes(x.name)))
    .map((p) => ({ id: p.id, tenant: p.tenant, division: p.divisions[0].division, owner_short_name: p.owner.short_name, funnel_status: p.funnel_status, products: p.products.filter((x) => names.includes(x.name)).map((x) => x.name), created_at: p.created_at }));
}
function search<T extends { name: string }>(items: T[], query: string | null) {
  return items.filter((v) => v.name.toLowerCase().includes((query ?? "").toLowerCase())).slice(0, 20);
}
function findOrCreate<T extends {id: string; name: string}>(list: T[], item: T) {
  const old = list.find((v) => v.name.toLowerCase() === item.name.toLowerCase());
  if (old) return { item: old, created: false };
  list.unshift(item);
  return { item, created: true };
}
const json = (v: unknown, status = 200) => Response.json(v, { status });
function error(message: string, status = 400) { return json({ error: { message } }, status); }
function mockChat(body: {thread_id: string; message?: MockThread["messages"][number]}) {
  if (!body.message) return error("Approval tool AI tidak disimulasikan.", 409);
  const msg = body.message;
  const prompt = msg.parts.map((p) => p.text).join(" ");
  let thread = threads.find((t) => t.id === body.thread_id);
  if (!thread) { thread = { id: body.thread_id, title: prompt.slice(0, 60) || "Chat demo", created_at: Date.now(), updated_at: Date.now(), messages: [] }; threads.unshift(thread); }
  const reply = "Ini respons simulasi AI untuk preview. Data yang ditampilkan sepenuhnya sintetis. Tidak ada permintaan ke OpenRouter atau Google Workspace.";
  const messageId = uid();
  thread.messages.push(msg, { id: messageId, role: "assistant", parts: [{ type: "text", text: reply }] });
  thread.updated_at = Date.now();
  const chunks = [{type:"start",messageId}, {type:"text-start",id:"demo-text"}, {type:"text-delta",id:"demo-text",delta:reply}, {type:"text-end",id:"demo-text"}, {type:"finish",finishReason:"stop"}];
  return new Response(chunks.map((x) => `data: ${JSON.stringify(x)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1", "Cache-Control": "no-cache" } });
}

const targets: ProductTargetView[] = [...new Set(products.map(p=>p.name))].map((name,i)=>({id:"demo-target-"+i,product_name:name,year:now.getFullYear(),currency:"IDR",q1:500000000,q2:750000000,q3:1000000000,q4:1250000000,total:3500000000,updated_at:Date.now()}));
const savedViews: SavedViewView[] = [];
const aiProviders: AiProviderView[] = [];
let builtinFallback = true;
const aiConfig = () => ({providers:[...aiProviders].sort((a,b)=>(a.priority??999)-(b.priority??999)),builtin:{configured:true,model:settings.ai_model,fallback:builtinFallback}});
const comments = new Map<string,ProjectCommentView[]>();
const histories = new Map<string,ProjectHistoryEntry[]>();
const attachments = new Map<string,(ProjectAttachmentView & {file:File})[]>();
const batches: ImportBatchDetail[] = [];
function projectHistory(project: ProjectDetailView) {
  if (!histories.has(project.id)) histories.set(project.id,[{id:uid(),at:project.created_at,source:"manual",actor:project.owner,kind:"created",changes:[],detail:null}]);
  return histories.get(project.id)!;
}
function editProject(project:ProjectDetailView,body:ProjectBody) {
  const before = {...project};
  const history=projectHistory(project);
  const updated=applyProject(project,body);
  const changes = Object.keys(body).flatMap(field=>{
    const a=before[field as keyof ProjectView],b=updated[field as keyof ProjectView];
    return a!==b && (a===null || ["string","number","boolean"].includes(typeof a)) && (b===null || ["string","number","boolean"].includes(typeof b)) ? [{field,before:a as string|number|boolean|null,after:b as string|number|boolean|null}] : [];
  });
  history.unshift({id:uid(),at:Date.now(),source:"manual",actor:admin,kind:"updated",changes,detail:null});
  return updated;
}
function insight(url: URL,ids:string[]):InsightsResponse {
  const year=Number(url.searchParams.get("year"))||now.getFullYear(), quarter=Number(url.searchParams.get("quarter"))||Math.ceil((now.getMonth()+1)/3);
  const rows=projects.filter(p=>matchProject(p,ids));
  const open=rows.filter(p=>!p.is_closed);
  const money=(rows:ProjectView[],product?:string):MoneyPair=>rows.reduce((s,p)=>{const amount=p.deal_value/(product?Math.max(1,p.products.length):1);s[p.deal_currency==="USD"?"usd":"idr"]+=amount;return s;},{idr:0,usd:0});
  const inQuarter=(date:string|null,q:number)=>!!date&&Number(date.slice(0,4))===year&&Math.ceil(Number(date.slice(5,7))/3)===q;
  const target=(q:number,name?:string):MoneyPair=>targets.filter(t=>t.year===year&&(!name||t.product_name===name)).reduce((s,t)=>{s[t.currency==="USD"?"usd":"idr"]+=t[("q"+q) as "q1"|"q2"|"q3"|"q4"];return s;},{idr:0,usd:0});
  const won=(q:number)=>rows.filter(p=>p.funnel_status==="won"&&inQuarter(p.closed_on,q));
  const forecast=(q:number)=>open.filter(p=>inQuarter(p.target_close_month,q));
  const statuses=["above_funnel","in_funnel","commit"] as const;
  const names=[...new Set(products.filter(p=>ids.includes(p.tenant.id)).map(p=>p.name))];
  return {year,quarter,quarters:[1,2,3,4].map(q=>({quarter:q,won:money(won(q)),commit:money(forecast(q).filter(p=>p.funnel_status==="commit")),in_funnel:money(forecast(q).filter(p=>p.funnel_status==="in_funnel")),above_funnel:money(forecast(q).filter(p=>p.funnel_status==="above_funnel")),target:target(q)})),
    funnel:statuses.map(status=>{const v=open.filter(p=>p.funnel_status===status);return {status,count:v.length,value:money(v)}}),
    products:names.map(name=>({name,target:target(quarter,name),won:money(won(quarter).filter(p=>p.products.some(x=>x.name===name)),name),forecast:money(forecast(quarter).filter(p=>p.products.some(x=>x.name===name)),name)})),
    deal_mix:(["new","renewal","unset"] as const).map(type=>({type,count:open.filter(p=>(p.deal_type??"unset")===type).length})),
    distributors:[...new Set(open.map(p=>p.distributor).filter((x):x is string=>!!x))].map(name=>{const v=open.filter(p=>p.distributor===name);return {name,count:v.length,value:money(v)}}),
    leaderboard:teamPeople(ids).map(personnel=>{const w=won(quarter).filter(p=>p.owner.id===personnel.id),l=rows.filter(p=>p.owner.id===personnel.id&&p.funnel_status==="lost"&&inQuarter(p.closed_on,quarter));return {personnel,won_count:w.length,won:money(w),lost_count:l.length,win_rate:w.length+l.length?w.length/(w.length+l.length):null}})};
}

/* Project Intelligence preview: all evidence and changes are synthetic and tab-local. */
const demoProposals: Proposal[] = [];
const demoRecords: ProjectRecord[] = [];
const scopedProject = (projectId: string, tenantId: string) =>
  required(projects.find(item => item.id === projectId && item.divisions.some(d => d.tenant.id === tenantId)), "Project");
const snapshot = (p: ProjectDetailView): Proposal["baseline"] => ({
  customer_id: p.customer.id, funnel_revision: 1, funnel_status: p.funnel_status, current_stage: p.current_stage
});
function createDraft(project: ProjectDetailView, tenantId: string, fields: DraftFields, source: Proposal["source"], evidence: string, options: Partial<Proposal> = {}): Proposal {
  const at = Date.now();
  return { id: uid(), tenant_id: tenantId, project_id: project.id, source, version: 1,
    ...fields, status: "pending", created_at: at, processing_mode: source === "whatsapp" ? "shadow" : null,
    automatic: false, classification: null, review_reason: source === "whatsapp" ? "shadow" : null,
    policy_revision: null, batch_id: null, result_id: null, approved_at: null, related: null, conflict_code: null,
    reconciliation: false, evidence: [{ event_id: uid(), revision: 1, sender: "Demo sender", body: evidence, occurred_at: at - 3600000, ingested_at: at }],
    baseline: snapshot(project), current: snapshot(project), reason: null, ...options };
}
const demoOpenProjects = teams.map(t => required(projects.find(p => p.id.startsWith("demo-project-5-") && p.tenant.id === t.id && !p.is_closed), "Demo project"));
const demoFields = (kind: DraftFields["kind"], summary: string, value: string | null = null, assignee: string | null = null, deadline: string | null = null): DraftFields => ({kind,summary,value,assignee,deadline});
const nextDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0,10);
const fixtureDrafts = [
  { project: demoOpenProjects[0], source: "whatsapp" as const, fields: demoFields("update","POC agent rollout berhasil pada 12 endpoint demo."), evidence: "Demo group: 12 endpoint berhasil mengirim telemetri. Tim akan melanjutkan validasi." },
  { project: demoOpenProjects[1], source: "gmail" as const, fields: demoFields("action","Kirim hasil validasi dan jadwal workshop berikutnya",null,"Alex Demo",nextDate), evidence: "Email simulasi: mohon kirim hasil validasi dan usulan jadwal workshop." },
  { project: demoOpenProjects[2], source: "calendar" as const, fields: demoFields("activity","Workshop teknis dan validasi success criteria",today), evidence: "Calendar simulasi: workshop dengan tim teknis, agenda dan hasil validasi." },
  { project: demoOpenProjects[3], source: "whatsapp" as const, fields: demoFields("blocker","Koneksi lab demo belum dapat menjangkau endpoint test.",null,"Reno Demo",nextDate), evidence: "Demo group: akses ke lab masih tertahan, perlu pengecekan firewall." },
  { project: demoOpenProjects[4], source: "manual" as const, fields: demoFields("stage","Usulan melanjutkan project ke POC","poc"), evidence: "Catatan simulasi: customer menyetujui rencana evaluasi." },
  { project: demoOpenProjects[5], source: "whatsapp" as const, fields: demoFields("update","Baseline monitoring sudah dicatat."), evidence: "Demo group: baseline metrik sudah tersedia.", options: {status:"applied",processing_mode:"assisted",automatic:true,policy_revision:1,batch_id:"demo-batch-1",approved_at:Date.now()} as Partial<Proposal> }
];
for (const f of fixtureDrafts) demoProposals.push(createDraft(f.project,f.project.tenant.id,f.fields,f.source,f.evidence,f.options));
function addDemoRecord(item: Proposal) {
  const record: ProjectRecord = {id:uid(),project_id:item.project_id,tenant_id:item.tenant_id,source:item.source,version:1,kind:item.kind,summary:item.summary,assignee:item.assignee,deadline:item.deadline,automatic:item.automatic,status:item.kind==="action"||item.kind==="blocker"?"open":"accepted",updated_at:Date.now()};
  demoRecords.unshift(record);
  item.result_id=record.id;
}
addDemoRecord(demoProposals[5]);
demoRecords.push({id:uid(),project_id:demoOpenProjects[0].id,tenant_id:demoOpenProjects[0].tenant.id,source:"manual",version:1,kind:"action",summary:"Konfirmasi jadwal uji beban",assignee:"Alex Demo",deadline:nextDate,status:"open",updated_at:Date.now()});
const demoConnections: WhatsAppConnection[] = teams.map((team,i) => ({
  tenant_id:team.id,status:i===0?"enabled":"disabled",mode:i===0?"shadow":"disabled",interval_minutes:15,window_minutes:30,
  gateway_state:null,gateway_at:null,last_event_at:i===0?Date.now()-3600000:null,last_error:null,gap_since:null,failed:0,queued:0,
  groups:i===0?[{group_id:"100000000000000000@g.us",project_id:demoOpenProjects[0].id,enabled:true,owner_id:admin.id,routine_owner:null,sender:null,routines:[]}]:[]
}));
function viewIntelligence(q: URLSearchParams, ids: string[]): IntelligenceView {
  const projectId=q.get("project_id"), status=q.get("status")??(projectId?"all":"active");
  const scope = (item: {tenant_id:string;project_id:string}) => ids.includes(item.tenant_id) && (!projectId||item.project_id===projectId);
  const all=demoProposals.filter(scope);
  const records=demoRecords.filter(scope);
  const open=records.filter(r=>r.status==="open");
  const pending=all.filter(p=>p.status==="pending"||p.status==="conflict");
  const offset=Math.max(0,Number(q.get("offset"))||0);
  const visible=all.filter(p=>(status==="all"|| (status==="active"?pending.includes(p):status==="automatic"?p.automatic:status==="reconcile"?p.reconciliation:p.status===status))&&(!q.get("source")||q.get("source")==="all"||p.source===q.get("source"))&&(!q.get("kind")||q.get("kind")==="all"||p.kind===q.get("kind")));
  const options=projects.filter(p=>!projectId||p.id===projectId).flatMap(p=>p.divisions.filter(d=>ids.includes(d.tenant.id)).map(d=>({id:p.id,tenant_id:d.tenant.id,label:p.customer.name+" · "+d.tenant.name,can_edit:true})));
  const recent=activities.filter(a=>a.project_id===projectId&&ids.includes(a.tenant.id));
  return {items:q.get("projects_only")==="1"?[]:visible.slice(offset,offset+50),has_more:visible.length>offset+50,records,projects:options,
    open_records:open,timeline_records:records,records_has_more:false,pending_count:pending.length,latest_record_at:records.length?Math.max(...records.map(r=>r.updated_at)):null,latest_activity_at:recent.length?Math.max(...recent.map(a=>a.updated_at)):null,
    daily:projectId?{date:today,activities:recent.filter(a=>a.date===today).length,progress:records.filter(r=>r.kind==="update").length,new_blockers:open.filter(r=>r.kind==="blocker").length,resolved_blockers:records.filter(r=>r.kind==="blocker"&&r.status==="resolved").length,outstanding_actions:open.filter(r=>r.kind==="action").length,pending_reviews:pending.length,deadlines:open.flatMap(r=>r.deadline?[{id:r.id,summary:r.summary,deadline:r.deadline}]:[])}:null};
}

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(raw, location.origin);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/"))
    return originalFetch(input, init);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const p = url.pathname.replace(/\/$/, "");
  const q = url.searchParams;
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const headerIds = headers.get(TENANT_HEADER)?.split(",").filter((id) => allIds.includes(id));
  const ids = headerIds?.length ? headerIds : selected;
  // Selection is local to this tab.
  if (p === "/api/me/tenant-selection" && method === "PUT") {
    const body = init?.body ? JSON.parse(String(init.body)) : input instanceof Request ? await input.json() : {};
    const next = Array.isArray(body.tenant_ids) ? allIds.filter((id) => body.tenant_ids.includes(id)) : [];
    if (!next.length) return Response.json({ error: { message: "Choose at least one team." } }, { status: 400 });
    selected = next;
    return Response.json({ selected });
  }

  // All mock writes are tab-local and intentionally reset on reload.
  const [, , resource, id, action, child] = p.split("/");
  const multipart = init?.body instanceof FormData ? init.body : input instanceof Request && input.headers.get("content-type")?.includes("multipart/form-data") ? await input.formData() : null;
  const body = method === "GET" || multipart ? {} : init?.body ? JSON.parse(String(init.body)) : input instanceof Request && input.body ? await input.json() : {};
  try {

    if (resource === "intelligence") {
      if (!id && method==="GET") return json(viewIntelligence(q,ids));
      if (id==="whatsapp" && method==="GET") return json({available:true,live:false,connections:demoConnections.filter(c=>ids.includes(c.tenant_id))});
      if (id==="whatsapp" && method==="POST" && action==="import") {
        const c=demoConnections.find(item=>item.tenant_id===body.tenant_id && ids.includes(item.tenant_id));
        const group=c?.groups.find(g=>g.enabled && g.group_id===body.group_id);
        if(!c || c.status!=="enabled" || !group || body.approved!==true)
          return error("Periksa izin grup demo.",403);
        if(body.messages.some((m:{withdrawn?:boolean;revision?:number})=>m.withdrawn || m.revision))
          return error("Koreksi dan penarikan belum disimulasikan di preview.",501);
        const project=scopedProject(group.project_id,c.tenant_id);
        for(const message of body.messages){
          const draft=createDraft(project,c.tenant_id,demoFields("update",message.body),"whatsapp",message.body);
          draft.evidence[0].sender=message.sender;
          draft.evidence[0].occurred_at=message.occurred_at;
          demoProposals.unshift(draft);
        }
        c.last_event_at=Date.now();
        return json({accepted:body.messages.length,replayed:0,stale:0,corrected:0,withdrawn:0});
      }
      if (id==="whatsapp" && method==="POST" && !action) {
        const c=required(demoConnections.find(c=>c.tenant_id===body.tenant_id&&ids.includes(c.tenant_id)),"Tim");
        if(body.action==="enable"){c.status="enabled";c.mode="shadow";}
        else if(body.action==="disable"){c.status="disabled";c.mode="disabled";}
        else if(body.action==="disconnect"){c.status="disconnected";c.mode="disabled";c.groups=[];}
        else if(body.action==="configure"){c.mode=body.mode??"shadow";c.interval_minutes=body.interval_minutes??15;c.window_minutes=body.window_minutes??30;}
        else if(body.action==="map"){const p=scopedProject(body.project_id,c.tenant_id);c.groups.push({group_id:body.group_id,project_id:p.id,enabled:true,owner_id:p.owner.id,routine_owner:null,sender:null,routines:[]});}
        else if(body.action==="unmap"){c.groups=c.groups.filter(g=>g.group_id!==body.group_id);}
        else return error("Aksi WhatsApp ini belum disimulasikan.",501);
        return json({ok:true});
      }
      if (id==="manual" && method==="POST") {
        if(!ids.includes(body.tenant_id)) return error("Tim di luar lingkup preview.",403);
        const p=scopedProject(body.project_id,body.tenant_id);
        demoProposals.unshift(createDraft(p,body.tenant_id,demoFields(body.kind,body.summary,body.value??null,body.assignee??null,body.deadline??null),"manual",body.summary));
        return json({ok:true});
      }
      if (id==="records" && action && method==="POST") {
        const r=required(demoRecords.find(r=>r.id===action&&ids.includes(r.tenant_id)),"Item");
        if(r.version!==body.version)return error("Versi item berubah.",409);
        Object.assign(r,{summary:body.summary,assignee:body.assignee,deadline:body.deadline,status:body.status,version:r.version+1,updated_at:Date.now()});
        return json({ok:true});
      }
      if (action==="review" && method==="POST") {
        const item=required(demoProposals.find(p=>p.id===id&&ids.includes(p.tenant_id)),"Usulan");
        if(item.version!==body.version)return error("Versi usulan berubah.",409);
        const project=scopedProject(item.project_id,item.tenant_id);
        if(body.action==="edit"){for(const key of ["kind","summary","value","assignee","deadline"] as const)if(body[key]!==undefined)Object.assign(item,{[key]:body[key]});}
        else if(body.action==="reject")item.status="rejected";
        else if(body.action==="dismiss")item.status="dismissed";
        else if(body.action==="reconcile")item.reconciliation=false;
        else if(body.action==="rebase"){item.baseline=snapshot(project);item.current=snapshot(project);item.status="pending";}
        else if(body.action==="approve"){
          if(item.status!=="pending"&&item.status!=="conflict")return error("Usulan sudah ditinjau.",409);
          if(item.kind==="stage"&&item.value&&STAGES.some(s=>s.key===item.value)){editProject(project,{stage_keys:[...project.stages.map(s=>s.stage),item.value as StageKey]});}
          else if(item.kind==="funnel_status"&&item.value){editProject(project,{funnel_status:item.value as ProjectView["funnel_status"]});}
          else if(item.kind==="activity"){const a:ActivityView={id:uid(),project_id:project.id,project_name:project.customer.name,tenant:getTeam(item.tenant_id),personnel:admin,type:activityTypes.find(t=>t.id===body.type_id)??activityTypes[0],summary:item.summary,date:item.value??today,source:item.source,evidence:[],can_edit:true,created_at:Date.now(),updated_at:Date.now()};activities.unshift(a);item.result_id=a.id;}
          else if(item.kind==="resolution"){const r=demoRecords.find(r=>r.id===item.value&&r.project_id===item.project_id&&r.tenant_id===item.tenant_id);if(!r)return error("Item tidak ditemukan.");r.status="resolved";r.version++;r.updated_at=Date.now();item.result_id=r.id;}
          else addDemoRecord(item);
          item.status="applied";item.approved_at=Date.now();item.current=snapshot(project);
        } else return error("Aksi review belum disimulasikan.",501);
        item.version++;
        return json({status:item.status});
      }
      return error("Endpoint Project Intelligence ini belum disimulasikan.",501);
    }
    if (resource === "targets") {
      if (method==="GET") return json({items:targets.filter(t=>t.year===Number(q.get("year")??now.getFullYear()))});
      if (method==="PUT") {const t=targets.find(t=>t.product_name===body.product_name&&t.year===body.year&&t.currency===body.currency)??{id:uid()};Object.assign(t,body,{total:body.q1+body.q2+body.q3+body.q4,updated_at:Date.now()});if(!targets.includes(t as ProductTargetView))targets.push(t as ProductTargetView);return json(t);}
      if (method==="DELETE") return json(remove(targets,id));
    }
    if (resource==="reports"&&id==="insights") return json(insight(url,ids));
    if (resource==="saved-views"){
      if(method==="GET")return json({items:savedViews.filter(v=>!q.get("page")||v.page===q.get("page"))});
      if(method==="POST"){const view={id:uid(),...body,updated_at:Date.now()};savedViews.unshift(view);return json(view,201);}
      if(method==="PATCH"){const view=findById(savedViews,id);Object.assign(view,body,{updated_at:Date.now()});return json(view);}
      if(method==="DELETE")return json(remove(savedViews,id));
    }
    if(resource==="ai-providers"){
      if(method==="GET")return json(aiConfig());
      if(method==="PUT"&&id==="chain"){for(const v of aiProviders){const index=body.order.indexOf(v.id);v.priority=index<0?null:index+1;}builtinFallback=body.builtin_fallback??true;return json(aiConfig());}
      if(method==="POST"&&!id){const v:AiProviderView={id:uid(),name:body.name,kind:body.kind,base_url:body.base_url??null,api_key_hint:"••••",model:body.model,priority:null,updated_at:Date.now()};aiProviders.push(v);return json(v,201);}
      if(method==="POST"&&action==="test")return json({ok:true,message:"Simulasi preview (tidak menghubungi provider).",models:[findById(aiProviders,id).model]});
      if(method==="PATCH"){const v=findById(aiProviders,id);for(const key of ["name","kind","base_url","model"] as const)if(body[key]!==undefined)Object.assign(v,{[key]:body[key]});v.updated_at=Date.now();return json(v);}
      if(method==="DELETE")return json(remove(aiProviders,id));
    }
    if(resource==="google-import"){
      if(method==="GET"&&id==="batches")return json(action?findById(batches,action):{items:batches.map(({candidates,...b})=>b)});
      if(method==="POST"&&id==="scan"){const b:ImportBatchDetail={id:uid(),from:body.from,to:body.to,sources:body.sources??[],item_count:0,created_at:Date.now(),counts:{pending:0,imported:0,skipped:0,failed:0},candidates:[]};batches.unshift(b);return json(b);}
      if(method==="POST"&&id==="commit")return json({items:[]});
      if(method==="POST"&&id==="skip")return json({skipped:0});
    }
    if (resource === "settings") {
      if (method === "PATCH" && !id) { Object.assign(settings, body); for (const project of projects) { project.is_stale = !project.is_closed && project.days_since_update > settings.stale_days; project.is_poc_too_long = !project.is_closed && !project.poc_end && (project.aging_poc ?? 0) > settings.poc_warn_days; } return json(settings); }
      if (method === "GET" && id === "ai-models") return json([{id:"preview/demo", name:"Demo AI (simulated)", context_length:32000, prompt_usd_per_mtok:0, completion_usd_per_mtok:0}]);
      if (method === "GET" && id === "ai-usage") return json({month:q.get("month") ?? currentMonth, rows:staff.slice(0,6).map((p,i)=>({personnel_id:p.id,full_name:p.full_name,turns:i+2,input_tokens:(i+2)*1000,output_tokens:(i+2)*400,cost_usd:0})),total:{turns:27,input_tokens:27000,output_tokens:10800,cost_usd:0}});
      if (method === "GET") return json(settings);
    }
    if (resource === "google" && id === "test" && method === "POST") return json({emails:[],events:[]});
    if (resource === "chat") {
      if (method === "POST" && !id) return mockChat(body);
      if (id === "threads" && method === "GET") return json(action ? findById(threads,action) : threads.map(({messages: _messages,...t})=>t));
      if (id === "threads" && method === "DELETE" && action) return json(remove(threads,action));
    }
    if (resource === "tenants") {
      if (!id && method === "GET") return json(teams.map(tenantView));
      if (!id && method === "POST") {
        const t: TenantAccessView = { ...teams[0], id:uid(), name:body.name, division:body.division ?? "tps" };
        teams.push(t); syncSelection(); return json(tenantView(t),201);
      }
      const t = getTeam(id);
      if (action === "members") {
        if (method === "GET") return json(people.filter((p)=>p.memberships.some((m)=>m.tenant.id===t.id)).map((p)=>tenantMember(p,t.id)));
        const person = getPerson(child ?? body.personnel_id);
        let membership = person.memberships.find((m)=>m.tenant.id===t.id);
        if (!membership) { membership = {tenant:t,active:true,is_tenant_admin:false}; person.memberships.push(membership); }
        if (method === "POST") membership.active = true;
        if (body.active !== undefined) membership.active = body.active;
        if (body.is_tenant_admin !== undefined) membership.is_tenant_admin = body.is_tenant_admin;
        if (!membership.active) { membership.is_tenant_admin=false; setProducts(person,t.id,[]); }
        else if (body.product_ids !== undefined) setProducts(person,t.id,body.product_ids);
        return json(tenantMember(person,t.id),method==="POST"?201:200);
      }
      if (method==="GET" && action==="reactivation-preview") return json({tenant:tenantView(t),deactivations:[]});
      if (method==="GET" && action==="delete-preview") return json({tenant:t,status:tenantView(t).status,counts:{projects:projects.filter((p)=>p.tenant.id===t.id).length,activities:activities.filter((a)=>a.tenant.id===t.id).length,products:products.filter((v)=>v.tenant.id===t.id).length,memberships:people.filter((p)=>p.memberships.some((m)=>m.tenant.id===t.id)).length,project_stages:projects.filter((p)=>p.tenant.id===t.id).reduce((n,p)=>n+p.stages.length,0),evidence:0,personnel_products:0,audit_log:0},retention_note:"Hanya data demo dalam tab ini."});
      if (method==="POST" && action==="archive") { archived.add(t.id);syncSelection();return json(tenantView(t)); }
      if (method==="POST" && action==="reactivate") { archived.delete(t.id);syncSelection();return json(tenantView(t)); }
      if (method==="PATCH" && !action) { if(body.name)t.name=body.name;if(body.division)t.division=body.division;return json(tenantView(t)); }
      if (method==="DELETE" && !action) {
        if(body.confirm_name!==t.name)return error("Nama tim tidak sama.");
        for(const person of people){person.memberships=person.memberships.filter((m)=>m.tenant.id!==t.id);setProducts(person,t.id,[]);}
        for(const v of [...products])if(v.tenant.id===t.id)remove(products,v.id);
        for(const v of [...activities])if(v.tenant.id===t.id)remove(activities,v.id);
        for(const v of [...projects]){if(v.tenant.id===t.id)remove(projects,v.id);else v.divisions=v.divisions.filter((d)=>d.tenant.id!==t.id);}
        for(const v of [...certifications]){v.tenants=v.tenants.filter((m)=>m.id!==t.id);if(!v.tenants.length)remove(certifications,v.id);}
        remove(teams,t.id);archived.delete(t.id);syncSelection();return json({id:t.id});
      }
    }
    if (resource === "suggestions") {
      if (method === "GET" && id === "implemented") return json(suggestions.filter((s)=>s.status==="implemented").map((s)=>({id:s.id,title:s.title,implemented_version:s.implemented_version})));
      if (method === "GET") return json(suggestions.filter((s)=>!q.get("status")||s.status===q.get("status")));
      if (method === "POST") { const s:SuggestionView={id:uid(),title:body.title,body:body.body,status:"new",implemented_version:null,author:admin,sender_tenants:teams.filter((t)=>ids.includes(t.id)),created_at:Date.now(),updated_at:Date.now()};suggestions.unshift(s);return json(s,201); }
      if (method === "PATCH") { const s=findById(suggestions,id);Object.assign(s,{status:body.status,implemented_version:body.status==="implemented"?body.implemented_version:null,updated_at:Date.now()});return json(s); }
    }
    if (resource === "customers" || resource === "sales-people") {
      const list: (CustomerView | SalesPersonView)[] = resource === "customers" ? customers : salesPeople;
      if (method === "GET") return json(search(list.filter((v)=>!("division" in v)||!q.get("division_id")||v.division.id===q.get("division_id")),q.get("q")));
      if (method === "POST" && !id) {
        const base = {id:uid(),name:body.name,normalized_name:String(body.name).toLowerCase(),created_at:Date.now(),updated_at:Date.now()};
        const result = resource==="customers"?findOrCreate(customers,base):findOrCreate(salesPeople,{...base,division:findById(salesDivisions,body.division_id)});
        return json(result,result.created?201:200);
      }
      const record = findById(list,id);
      if (method==="PATCH") {Object.assign(record,{name:body.name,normalized_name:String(body.name).toLowerCase(),updated_at:Date.now()});return json(record);}
      if (method==="POST" && action==="merge") {
        const target=findById(list,body.into_id);
        for(const project of projects){if(resource==="customers"&&project.customer.id===record.id)project.customer=target;else if(resource==="sales-people"&&project.sales_person?.id===record.id){project.sales_person=target;if("division" in target)project.sales_division=target.division;}}
        if(resource==="customers")remove(customers,id);else remove(salesPeople,id);return json(target);
      }
    }
    if (resource === "activity-types") {
      if(method==="GET")return json(search(activityTypes,q.get("q")));
      if(method==="POST"){const result=findOrCreate(activityTypes,{id:uid(),name:body.name,normalized_name:String(body.name).toLowerCase()});return json(result,result.created?201:200);}
    }
    if (resource === "products") {
      if(method==="GET"&&id==="suggestions")return json([...new Map(products.map((p)=>[p.name,{name:p.name,color:p.color}])).values()]);
      if(method==="POST"){const record:ProductView={id:uid(),tenant:getTeam(body.tenant_id??ids[0]),name:body.name,color:body.color,active:true,created_at:Date.now(),updated_at:Date.now()};products.unshift(record);return json(record,201);}
      if(method==="PATCH"){const record=findById(products,id);Object.assign(record,body,{updated_at:Date.now()});return json(record);}
      if(method==="DELETE"){for(const person of people){person.product_ids=person.product_ids.filter((x)=>x!==id);person.products=person.products.filter((x)=>x.id!==id);}for(const project of projects){project.product_ids=project.product_ids.filter((x)=>x!==id);project.products=project.products.filter((x)=>x.id!==id);project.is_bundle=project.products.length>1;}return json(remove(products,id));}
    }
    if(resource==="divisions"){
      if(method==="POST"){const record:DivisionView={id:uid(),name:body.name,code:body.code,active:true};salesDivisions.push(record);return json(record,201);}
      if(method==="PATCH"){const record=findById(salesDivisions,id);Object.assign(record,body);return json(record);}
    }
    if(resource==="personnel"){
      if(method==="POST"){const person=member(uid(),body.short_name,body.tenant_id?[getTeam(body.tenant_id)]:[],body.role);Object.assign(person,{full_name:body.full_name,email:body.email,title:body.title??null,supervisor_id:body.supervisor_id??null,linked:false,created_at:Date.now(),updated_at:Date.now()});if(body.tenant_id)setProducts(person,body.tenant_id,body.product_ids??[]);people.push(person);return json(person,201);}
      if(method==="PATCH"){const person=getPerson(id);Object.assign(person,body,{updated_at:Date.now()});person.is_admin=person.role==="admin";return json(person);}
      if(method==="PUT"&&action==="products")return json(setProducts(getPerson(id),body.tenant_id??ids[0],body.product_ids??[]));
    }
    if(resource==="projects"){
      if(method==="POST"&&id==="bulk")return json({items:(body.ids as string[]).map(id=>{try{editProject(findById(projects,id),body.patch);return {id,ok:true,error:null};}catch(e){return {id,ok:false,error:String(e)};}})});
      if(id&&["history","comments","attachments"].includes(action)){
        const project=findById(projects,id);
        if(action==="history")return json({items:projectHistory(project)});
        if(action==="comments"){
          if(!comments.has(id))comments.set(id,[]);
          const list=comments.get(id)!;
          if(method==="GET")return json({items:list});
          if(method==="DELETE")return json(remove(list,child));
          const message=String(body.body??"");
          const mentions=[...new Set([...message.matchAll(/@\{([A-Za-z0-9_-]+)\}/g)].map(m=>m[1]))].flatMap(id=>{const person=people.find(p=>p.id===id);return person?[{id,full_name:person.full_name}]:[]});
          if(method==="POST"){const c:ProjectCommentView={id:uid(),body:message,author:admin,mentions,created_at:Date.now(),edited:false,can_edit:true,can_delete:true};list.unshift(c);return json(c,201);}
          if(method==="PATCH"){const c=findById(list,child);Object.assign(c,{body:message,mentions,edited:true});return json(c);}
        }
        if(action==="attachments"){
          if(!attachments.has(id))attachments.set(id,[]);
          const list=attachments.get(id)!;
          if(method==="GET"&&child){const item=findById(list,child);return new Response(item.file,{headers:{"Content-Type":item.content_type,"Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(item.file_name)}});}
          if(method==="GET")return json({items:list.map(({file,...a})=>a)});
          if(method==="DELETE")return json(remove(list,child));
          if(method==="POST"){const file=multipart?.get("file");if(!(file instanceof File)||file.size>10*1024*1024)return error("Pilih file maksimal 10 MB.");const item:ProjectAttachmentView={id:uid(),file_name:file.name,content_type:file.type||"application/octet-stream",size:file.size,uploader:admin,created_at:Date.now(),can_delete:true};list.unshift({...item,file});return json(item,201);}
        }
      }
      if(method==="GET"&&id==="link-candidates")return json(candidates(q.get("tenant_id")??ids[0],q.get("customer_id")??"",q.get("product_ids")?.split(",")??[]));
      if(method==="POST"&&!id){
        const b=body as ProjectBody;const t=getTeam(b.tenant_id??ids[0]);const possible=candidates(t.id,b.customer_id??"",b.product_ids??[]);
        const chosen=b.link==="new"?undefined:b.link&&b.link!=="auto"?possible.find((x)=>x.id===b.link):possible.length===1?possible[0]:undefined;
        if(chosen){const project=findById(projects,chosen.id);project.divisions.push({tenant:t,division:t.division,owner:getPerson(b.owner_id),is_origin:false,can_leave:true});project.product_ids=[...new Set([...project.product_ids,...(b.product_ids??[])])];return json({...refreshProject(project),joined:true});}
        if(b.link!=="new"&&possible.length>1)return json({error:{message:"Pilih deal pasangan.",fields:{link:"link_required"}}},409);
        return json(newProject(b,ids),201);
      }
      if(id&&method!=="GET"){const project=findById(projects,id);
        if(method==="PATCH"&&!action)return json(editProject(project,body));
        if(method==="DELETE"&&!action)return json(remove(projects,id));
        if(method==="POST"&&action==="leave"){const d=required(project.divisions.find((d)=>d.tenant.id===body.tenant_id&&!d.is_origin),"Divisi pasangan");project.divisions=project.divisions.filter((v)=>v!==d);const copy:ProjectDetailView={...structuredClone(project),id:uid(),tenant:d.tenant,owner:d.owner,divisions:[{...d,is_origin:true,can_leave:false}],stages:[],created_at:Date.now(),updated_at:Date.now()};projects.unshift(copy);return json(copy,201);}
        if(action==="stages"){
          if(method==="POST")project.stages.push({id:uid(),stage:body.stage,date:body.date??today});
          if(method==="PATCH"){const s=findById(project.stages,child);s.date=body.date;}
          if(method==="DELETE")remove(project.stages,child);
          project.funnel_status=initialStatus(project.stages.map((s)=>s.stage));return json(refreshProject(project),method==="POST"?201:200);
        }
      }
    }
    if(resource==="activities"&&method!=="GET"){
      if(method==="DELETE")return json(remove(activities,id));
      const record:ActivityView=method==="POST"?{id:uid(),project_id:body.project_id??null,project_name:projects.find(p=>p.id===body.project_id)?.customer.name??null,tenant:getTeam(body.tenant_id??ids[0]),personnel:getPerson(body.personnel_id),type:findById(activityTypes,body.type_id),date:body.date,summary:body.summary,source:"manual",evidence:(body.evidence_links??[]).map((url:string)=>({id:uid(),kind:"link",url,subject:null,from_addr:null,occurred_at:null,snippet:null})),can_edit:true,created_at:Date.now(),updated_at:Date.now()}:findById(activities,id);
      if(body.type_id)record.type=findById(activityTypes,body.type_id);if(body.date)record.date=body.date;if(body.summary!==undefined)record.summary=body.summary;record.updated_at=Date.now();if(method==="POST")activities.unshift(record);return json(record,method==="POST"?201:200);
    }
    if(resource==="certifications"&&method!=="GET"){
      if(method==="DELETE")return json(remove(certifications,id));
      const person=getPerson(body.personnel_id??(method==="PATCH"?findById(certifications,id).personnel.id:admin.id));
      const record:CertificationView=method==="POST"?{id:uid(),personnel:person,issuer:body.issuer,product:null,name:body.name,kind:body.kind,status:body.status,date:body.date,expiry:null,expiry_status:null,can_edit:true,tenants:person.memberships.filter((m)=>m.active&&ids.includes(m.tenant.id)).map((m)=>m.tenant),created_at:Date.now(),updated_at:Date.now()}:findById(certifications,id);
      for(const key of ["issuer","name","kind","status","date","expiry"] as const)if(body[key]!==undefined)Object.assign(record,{[key]:body[key]});
      if(body.product_id!==undefined)record.product=products.find((p)=>p.id===body.product_id)??null;
      record.expiry_status=expiryStatus(record.expiry,today);record.updated_at=Date.now();if(method==="POST")certifications.unshift(record);return json(record,method==="POST"?201:200);
    }
  } catch (e) { return error(e instanceof Error?e.message:"Mock request failed."); }
  if (method !== "GET") return error("Endpoint mock belum didukung.", 501);

  if (p === "/api/me") return Response.json({ ...me, tenants: { access: activeTeams(), selected } });
  if (p === "/api/google/status") return Response.json({ status: "connected" });
  if (p === "/api/reports/summary") return Response.json(report(url, ids));
  if (p === "/api/projects") return Response.json(projectList(url, ids));
  if (p === "/api/projects/link-candidates") return Response.json([]);
  if (p.startsWith("/api/projects/")) {
    const item = projects.find((x) => x.id === p.split("/").pop() && matchProject(x, ids));
    return item ? Response.json(item) : Response.json({ error: { message: "Project not found." } }, { status: 404 });
  }
  if (p === "/api/personnel") return Response.json((q.get("scope") === "all" ? people : teamPeople(q.get("tenant_id") ? [q.get("tenant_id")!] : ids)).filter((p) => (q.get("include_inactive") === "1" || p.active) && (!q.get("role") || p.role === q.get("role"))));
  if (p === "/api/products") return Response.json(products.filter((x) => (q.get("tenant_id") ? x.tenant.id === q.get("tenant_id") : ids.includes(x.tenant.id)) && (q.get("active") !== "1" || x.active)));
  if (p === "/api/divisions") return Response.json(salesDivisions);
  if (p === "/api/activity-types") return Response.json(activityTypes);
  if (p === "/api/activities") return Response.json({ items: activities.filter((a) =>
    ids.includes(a.tenant.id) && (!q.get("project_id") || a.project_id === q.get("project_id")) && (!q.get("tps") || a.personnel.id === q.get("tps")) &&
    (!q.get("type") || a.type.id === q.get("type")) &&
    (!q.get("from") || a.date >= q.get("from")!) && (!q.get("to") || a.date <= q.get("to")!),
  ).sort((a,b) => b.date.localeCompare(a.date)).slice(0,200) });
  if (p === "/api/certifications") return Response.json({ items: certifications.filter((c) =>
    c.tenants.some((t) => ids.includes(t.id)) && (!q.get("tps") || c.personnel.id === q.get("tps")) &&
    (!q.get("kind") || c.kind === q.get("kind")) && (!q.get("status") || c.status === q.get("status")) &&
    (!q.get("issuer") || c.issuer === q.get("issuer")) && (!q.get("expiry") || c.expiry_status === q.get("expiry")),
  ) });
  if (p === "/api/certifications/issuers") return Response.json([...new Set(certifications.map((c)=>c.issuer))].sort());
  if (p === "/api/suggestions") return Response.json({ items: [] });
  if (p === "/api/suggestions/implemented") return Response.json([]);
  if (p === "/api/settings/public" || p === "/api/settings") return Response.json({ stale_days: 14, poc_warn_days: 21, ai_model: null, ai_daily_limit: 0, ai_zdr_only: true });
  return Response.json({ error: { message: "This endpoint is not included in the UI preview." } }, { status: 501 });
};
const badge = document.createElement("div");
badge.textContent = "UI PREVIEW · SYNTHETIC DATA · SESSION ONLY";
badge.setAttribute("role", "status");
badge.style.cssText = "position:fixed;z-index:9999;bottom:8px;right:8px;padding:6px 10px;border-radius:6px;background:#172554;color:white;font:11px system-ui;pointer-events:none";
document.body.append(badge);

