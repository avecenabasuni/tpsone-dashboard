// Fixture data sebelum migrasi 0018 (schema 0017, tanpa `tenant_id`).
//
// Baris ditulis dengan SQL mentah ke `MIGRATION_TEST_DB` karena schema Drizzle
// sudah memuat kolom `tenant_id` yang belum ada sebelum 0018. Nama kolom di
// setiap objek adalah nama kolom DB (snake_case).
//
// Isi sengaja kaya: personnel aktif dan nonaktif (termasuk admin ber-role
// staff dari seed 0001), produk aktif/nonaktif, project open/closed/soft
// delete dengan stage dan bundle, aktivitas dengan evidence, sertifikasi milik
// personnel aktif dan nonaktif, audit berbagai entitas, dan saran.

type Row = Record<string, string | number | null>;

const T0 = 1_790_000_000_000;

/** Personnel tambahan. Seed 0001 sudah berisi `psn_rizki_soeharto` (staff + admin) dan `psn_rizki_ardiansyah` (manager). */
export const personnelRows: Row[] = [
  {
    id: "psn_m0018_staff_a",
    email: "staff.a@berca.co.id",
    full_name: "Staff Aktif A",
    short_name: "StaffA",
    title: null,
    role: "staff",
    is_admin: 0,
    active: 1,
    user_id: null,
    created_at: T0,
    updated_at: T0,
  },
  {
    id: "psn_m0018_staff_b",
    email: "staff.b@berca.co.id",
    full_name: "Staff Aktif B",
    short_name: "StaffB",
    title: "Engineer",
    role: "staff",
    is_admin: 0,
    active: 1,
    user_id: null,
    created_at: T0,
    updated_at: T0,
  },
  {
    id: "psn_m0018_resigned",
    email: "resigned@berca.co.id",
    full_name: "Staff Resign",
    short_name: "Resign",
    title: null,
    role: "staff",
    is_admin: 0,
    active: 0,
    user_id: null,
    created_at: T0,
    updated_at: T0 + 1,
  },
  {
    id: "psn_m0018_resigned_mgr",
    email: "resigned.mgr@berca.co.id",
    full_name: "Manager Resign",
    short_name: "MgrResign",
    title: null,
    role: "manager",
    is_admin: 0,
    active: 0,
    user_id: null,
    created_at: T0,
    updated_at: T0 + 1,
  },
];

export const productRows: Row[] = [
  {
    id: "prd_m0018_veeam",
    name: "Veeam",
    color: "#16a34a",
    active: 1,
    created_at: T0,
    updated_at: T0,
  },
  {
    id: "prd_m0018_aws",
    name: "AWS",
    color: "#f59e0b",
    active: 1,
    created_at: T0,
    updated_at: T0,
  },
  {
    id: "prd_m0018_old",
    name: "Produk Lama",
    color: "#64748b",
    active: 0,
    created_at: T0,
    updated_at: T0,
  },
];

export const personnelProductRows: Row[] = [
  {
    personnel_id: "psn_rizki_soeharto",
    product_id: "prd_m0018_veeam",
    assigned_at: T0,
  },
  {
    personnel_id: "psn_m0018_staff_a",
    product_id: "prd_m0018_veeam",
    assigned_at: T0,
  },
  {
    personnel_id: "psn_m0018_staff_a",
    product_id: "prd_m0018_aws",
    assigned_at: T0,
  },
  {
    personnel_id: "psn_m0018_staff_b",
    product_id: "prd_m0018_aws",
    assigned_at: T0,
  },
  // Sisa penugasan personnel nonaktif (Req 18.6: jumlah baris tetap).
  {
    personnel_id: "psn_m0018_resigned",
    product_id: "prd_m0018_old",
    assigned_at: T0,
  },
];

export const customerRows: Row[] = [
  {
    id: "cus_m0018_bank",
    name: "Bank Contoh",
    normalized_name: "bank contoh",
    created_by: "psn_m0018_staff_a",
    created_at: T0,
    updated_at: T0,
  },
  {
    id: "cus_m0018_telco",
    name: "Telco Contoh",
    normalized_name: "telco contoh",
    created_by: "psn_m0018_staff_b",
    created_at: T0,
    updated_at: T0,
  },
];

function project(
  id: string,
  ownerId: string,
  customerId: string,
  extra: Row = {},
): Row {
  return {
    id,
    customer_id: customerId,
    owner_id: ownerId,
    sales_person_id: null,
    sales_division_id: "div_eri",
    deal_value_usd: 10_000,
    bant_budget: 25,
    bant_authority: 0,
    bant_need: 25,
    bant_timeline: 0,
    poc_start: null,
    poc_end: null,
    poc_result: null,
    notes: null,
    current_stage: null,
    is_closed: 0,
    created_by: ownerId,
    created_at: T0,
    updated_at: T0,
    deleted_at: null,
    ...extra,
  };
}

export const projectRows: Row[] = [
  // Open, bundle, POC berjalan.
  project("prj_m0018_open", "psn_m0018_staff_a", "cus_m0018_bank", {
    deal_value_usd: 50_000,
    current_stage: "poc",
    poc_start: "2026-10-05",
  }),
  // Closed won.
  project("prj_m0018_won", "psn_m0018_staff_b", "cus_m0018_telco", {
    deal_value_usd: 20_000,
    current_stage: "close_won",
    is_closed: 1,
  }),
  // Closed lost milik admin ber-role staff.
  project("prj_m0018_lost", "psn_rizki_soeharto", "cus_m0018_bank", {
    current_stage: "close_lost",
    is_closed: 1,
  }),
  // Soft delete.
  project("prj_m0018_deleted", "psn_m0018_staff_a", "cus_m0018_telco", {
    current_stage: "presentation",
    deleted_at: T0 + 10,
  }),
  // Milik personnel yang sudah resign.
  project("prj_m0018_resigned", "psn_m0018_resigned", "cus_m0018_telco", {
    current_stage: "sizing",
  }),
];

export const projectProductRows: Row[] = [
  { project_id: "prj_m0018_open", product_id: "prd_m0018_veeam" },
  { project_id: "prj_m0018_open", product_id: "prd_m0018_aws" },
  { project_id: "prj_m0018_won", product_id: "prd_m0018_aws" },
  { project_id: "prj_m0018_lost", product_id: "prd_m0018_veeam" },
  { project_id: "prj_m0018_deleted", product_id: "prd_m0018_aws" },
  { project_id: "prj_m0018_resigned", product_id: "prd_m0018_old" },
];

function stage(
  id: string,
  projectId: string,
  stageKey: string,
  date: string,
  createdBy: string,
): Row {
  return {
    id,
    project_id: projectId,
    stage: stageKey,
    date,
    created_by: createdBy,
    created_at: T0,
  };
}

export const projectStageRows: Row[] = [
  stage(
    "stg_m0018_1",
    "prj_m0018_open",
    "presentation",
    "2026-09-20",
    "psn_m0018_staff_a",
  ),
  stage(
    "stg_m0018_2",
    "prj_m0018_open",
    "poc",
    "2026-10-05",
    "psn_m0018_staff_a",
  ),
  stage(
    "stg_m0018_3",
    "prj_m0018_won",
    "demo_solution",
    "2026-10-02",
    "psn_m0018_staff_b",
  ),
  stage(
    "stg_m0018_4",
    "prj_m0018_won",
    "close_won",
    "2026-11-03",
    "psn_m0018_staff_b",
  ),
  stage(
    "stg_m0018_5",
    "prj_m0018_lost",
    "close_lost",
    "2026-11-10",
    "psn_rizki_soeharto",
  ),
  stage(
    "stg_m0018_6",
    "prj_m0018_deleted",
    "presentation",
    "2026-10-12",
    "psn_m0018_staff_a",
  ),
  stage(
    "stg_m0018_7",
    "prj_m0018_resigned",
    "sizing",
    "2026-10-15",
    "psn_m0018_resigned",
  ),
];

function activity(
  id: string,
  personnelId: string,
  date: string,
  type = "meeting",
): Row {
  return {
    id,
    personnel_id: personnelId,
    project_id: null,
    type,
    date,
    summary: `Aktivitas ${id}`,
    source: "manual",
    created_by: personnelId,
    created_at: T0,
    updated_at: T0,
  };
}

export const activityRows: Row[] = [
  activity("act_m0018_1", "psn_m0018_staff_a", "2026-10-06"),
  activity("act_m0018_2", "psn_m0018_staff_a", "2026-11-04", "demo"),
  activity("act_m0018_3", "psn_m0018_staff_b", "2026-11-05"),
  activity("act_m0018_4", "psn_m0018_resigned", "2026-10-20", "call"),
];

export const evidenceRows: Row[] = [
  {
    id: "evd_m0018_1",
    activity_id: "act_m0018_1",
    project_id: null,
    kind: "link",
    url: "https://example.com/bukti-1",
    created_by: "psn_m0018_staff_a",
    created_at: T0,
  },
  {
    id: "evd_m0018_2",
    activity_id: "act_m0018_3",
    project_id: null,
    kind: "link",
    url: "https://example.com/bukti-2",
    created_by: "psn_m0018_staff_b",
    created_at: T0,
  },
];

function cert(
  id: string,
  personnelId: string,
  kind: "training" | "certification",
  status: string,
  date: string,
  extra: Row = {},
): Row {
  return {
    id,
    personnel_id: personnelId,
    issuer: "PearsonVue",
    product_id: null,
    name: `Sertifikasi ${id}`,
    kind,
    status,
    date,
    expiry: null,
    created_at: T0,
    updated_at: T0,
    ...extra,
  };
}

export const certificationRows: Row[] = [
  cert("crt_m0018_1", "psn_m0018_staff_a", "training", "done", "2026-10-08", {
    product_id: "prd_m0018_veeam",
  }),
  cert(
    "crt_m0018_2",
    "psn_m0018_staff_a",
    "certification",
    "pass",
    "2026-11-02",
    { expiry: "2026-12-15", issuer: "Veeam University Partner" },
  ),
  cert("crt_m0018_3", "psn_m0018_staff_b", "training", "planned", "2026-11-20"),
  // Milik personnel nonaktif: tetap terhitung (Req 8.8, 8.11).
  cert(
    "crt_m0018_4",
    "psn_m0018_resigned",
    "certification",
    "pass",
    "2026-10-18",
    { expiry: "2026-12-01", product_id: "prd_m0018_old" },
  ),
  cert("crt_m0018_5", "psn_m0018_resigned", "training", "done", "2026-11-06"),
  cert(
    "crt_m0018_6",
    "psn_m0018_resigned_mgr",
    "certification",
    "failed",
    "2026-09-10",
    { issuer: "AWS Skill Builder" },
  ),
];

function audit(
  id: string,
  entity: string,
  entityId: string,
  action = "create",
): Row {
  return {
    id,
    actor_personnel_id: "psn_rizki_soeharto",
    source: "manual",
    entity,
    entity_id: entityId,
    action,
    changes_json: "{}",
    at: T0,
  };
}

export const auditRows: Row[] = [
  audit("aud_m0018_1", "project", "prj_m0018_open"),
  audit("aud_m0018_2", "project_stage", "stg_m0018_1"),
  audit("aud_m0018_3", "activity", "act_m0018_1"),
  audit("aud_m0018_4", "product", "prd_m0018_veeam"),
  audit("aud_m0018_5", "personnel", "psn_m0018_staff_a"),
  audit("aud_m0018_6", "customer", "cus_m0018_bank", "merge"),
  audit("aud_m0018_7", "certification", "crt_m0018_1"),
  audit("aud_m0018_8", "app_settings", "stale_days", "update"),
  audit("aud_m0018_9", "suggestion", "sug_m0018_1"),
];

/** Entitas Data_Per_Tenant di audit lama yang mendapat Tenant TPS 1 (Req 18.5). */
export const TENANT_AUDIT_ENTITIES = [
  "project",
  "project_stage",
  "activity",
  "product",
];

export const suggestionRows: Row[] = [
  {
    id: "sug_m0018_1",
    personnel_id: "psn_m0018_staff_a",
    title: "Saran satu",
    body: "Isi saran satu",
    status: "new",
    implemented_version: null,
    status_updated_by: null,
    created_at: T0,
    updated_at: T0,
  },
  {
    id: "sug_m0018_2",
    personnel_id: "psn_rizki_ardiansyah",
    title: "Saran dua",
    body: "Isi saran dua",
    status: "implemented",
    implemented_version: "1.1.0",
    status_updated_by: "psn_rizki_soeharto",
    created_at: T0,
    updated_at: T0,
  },
];

/** Urutan insert mengikuti foreign key. */
export const FIXTURE_TABLES: [string, Row[]][] = [
  ["personnel", personnelRows],
  ["products", productRows],
  ["personnel_products", personnelProductRows],
  ["customers", customerRows],
  ["projects", projectRows],
  ["project_products", projectProductRows],
  ["project_stages", projectStageRows],
  ["activities", activityRows],
  ["evidence", evidenceRows],
  ["certifications", certificationRows],
  ["audit_log", auditRows],
  ["suggestions", suggestionRows],
];

/** Statement INSERT berparameter untuk semua baris fixture. */
export function fixtureStatements(db: D1Database): D1PreparedStatement[] {
  return FIXTURE_TABLES.flatMap(([table, rows]) =>
    rows.map((row) => {
      const columns = Object.keys(row);
      const placeholders = columns.map(() => "?").join(", ");
      const names = columns.map((column) => `\`${column}\``).join(", ");
      return db
        .prepare(`INSERT INTO \`${table}\` (${names}) VALUES (${placeholders})`)
        .bind(...columns.map((column) => row[column] ?? null));
    }),
  );
}
