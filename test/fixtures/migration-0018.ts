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

// ---------------------------------------------------------------------------
// Angka laporan yang diharapkan (multi-tenant task 12.3).
//
// Semua angka di bawah DITULIS TANGAN dari Metric Definitions (design induk)
// dan perilaku sebelum migrasi 0018, yaitu sertifikasi personnel nonaktif ikut
// dihitung. `reportSummary` versi baru tidak bisa berjalan sebelum kolom
// `tenant_id` ada, jadi angka ini bukan hasil menjalankan kode baru.
//
// Acuan waktu: `REPORT_NOW` = 2026-11-26 12:00 WIB, jadi "hari ini" = 2026-11-26
// (hari Kamis). Semua project dibuat pada `T0` (21 September 2026 WIB).
//
// Baris per TPS (Req 2.9): staff aktif (Rizki, StaffA, StaffB), ditambah
// personnel nonaktif yang punya data di periode (Resign, MgrResign). Manager
// aktif (Rizki Ardiansyah) tidak punya baris.
// ---------------------------------------------------------------------------

export const REPORT_NOW = Date.parse("2026-11-26T05:00:00Z");

export const PERSON = {
  mgrResign: "psn_m0018_resigned_mgr",
  resign: "psn_m0018_resigned",
  rizki: "psn_rizki_soeharto",
  staffA: "psn_m0018_staff_a",
  staffB: "psn_m0018_staff_b",
} as const;

const STAGE_KEYS = [
  "presentation",
  "demo_solution",
  "sizing",
  "assessment",
  "poc",
  "tech_proposal",
  "close_won",
  "close_lost",
] as const;

/** Hitungan per stage dengan nol untuk stage yang tidak disebut. */
export function stageCounts(
  counts: Partial<Record<(typeof STAGE_KEYS)[number], number>> = {},
): Record<(typeof STAGE_KEYS)[number], number> {
  return Object.fromEntries(
    STAGE_KEYS.map((key) => [key, counts[key] ?? 0]),
  ) as Record<(typeof STAGE_KEYS)[number], number>;
}

const CERT_KEYS = [
  "training",
  "certification",
  "training_planned",
  "training_done",
  "certification_planned",
  "certification_passed",
  "certification_failed",
  "ongoing",
] as const;

/** Hitungan rekap sertifikasi dengan nol untuk kolom yang tidak disebut. */
export function certCounts(
  counts: Partial<Record<(typeof CERT_KEYS)[number], number>> = {},
): Record<(typeof CERT_KEYS)[number], number> {
  return Object.fromEntries(
    CERT_KEYS.map((key) => [key, counts[key] ?? 0]),
  ) as Record<(typeof CERT_KEYS)[number], number>;
}

type ExpectedKpi = {
  projects_handled: number;
  close_won: number;
  close_lost: number;
  poc: number;
  bundle: number;
  pipeline_count: number;
  pipeline_value_idr: number;
  pipeline_value_usd: number;
  win_rate: number | null;
};

export type ExpectedReport = {
  previous_month: string | null;
  kpi: ExpectedKpi;
  kpi_delta: ExpectedKpi | null;
  funnel: Record<(typeof STAGE_KEYS)[number], number>;
  breakdown: {
    rows: {
      id: string;
      active: boolean;
      projects_handled: number;
      stages: Record<(typeof STAGE_KEYS)[number], number>;
    }[];
    total: {
      projects_handled: number;
      stages: Record<(typeof STAGE_KEYS)[number], number>;
    };
  };
  /** Pasangan [start, end] per minggu. */
  weeks: [string, string][];
  /** Jumlah aktivitas per minggu, urut sama dengan baris breakdown. */
  series: { id: string; counts: number[] }[];
  cert_recap: {
    rows: { id: string; counts: ReturnType<typeof certCounts> }[];
    total: ReturnType<typeof certCounts>;
  };
};

/** Periode ALL: 4 project (yang soft delete tidak ikut), 12 minggu terakhir. */
export const EXPECTED_ALL: ExpectedReport = {
  previous_month: null,
  kpi: {
    projects_handled: 4,
    close_won: 1,
    close_lost: 1,
    poc: 1,
    bundle: 1,
    pipeline_count: 2,
    pipeline_value_idr: 0,
    pipeline_value_usd: 60_000,
    win_rate: 0.5,
  },
  kpi_delta: null,
  funnel: stageCounts({
    presentation: 1,
    demo_solution: 1,
    sizing: 1,
    poc: 1,
    close_won: 1,
    close_lost: 1,
  }),
  breakdown: {
    rows: [
      {
        id: PERSON.mgrResign,
        active: false,
        projects_handled: 0,
        stages: stageCounts(),
      },
      {
        id: PERSON.resign,
        active: false,
        projects_handled: 1,
        stages: stageCounts({ sizing: 1 }),
      },
      {
        id: PERSON.rizki,
        active: true,
        projects_handled: 1,
        stages: stageCounts({ close_lost: 1 }),
      },
      {
        id: PERSON.staffA,
        active: true,
        projects_handled: 1,
        stages: stageCounts({ presentation: 1, poc: 1 }),
      },
      {
        id: PERSON.staffB,
        active: true,
        projects_handled: 1,
        stages: stageCounts({ demo_solution: 1, close_won: 1 }),
      },
    ],
    total: {
      projects_handled: 4,
      stages: stageCounts({
        presentation: 1,
        demo_solution: 1,
        sizing: 1,
        poc: 1,
        close_won: 1,
        close_lost: 1,
      }),
    },
  },
  weeks: [
    ["2026-09-07", "2026-09-13"],
    ["2026-09-14", "2026-09-20"],
    ["2026-09-21", "2026-09-27"],
    ["2026-09-28", "2026-10-04"],
    ["2026-10-05", "2026-10-11"],
    ["2026-10-12", "2026-10-18"],
    ["2026-10-19", "2026-10-25"],
    ["2026-10-26", "2026-11-01"],
    ["2026-11-02", "2026-11-08"],
    ["2026-11-09", "2026-11-15"],
    ["2026-11-16", "2026-11-22"],
    ["2026-11-23", "2026-11-29"],
  ],
  series: [
    { id: PERSON.mgrResign, counts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { id: PERSON.resign, counts: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0] },
    { id: PERSON.rizki, counts: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { id: PERSON.staffA, counts: [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] },
    { id: PERSON.staffB, counts: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0] },
  ],
  cert_recap: {
    rows: [
      {
        id: PERSON.mgrResign,
        counts: certCounts({ certification: 1, certification_failed: 1 }),
      },
      {
        id: PERSON.resign,
        counts: certCounts({
          training: 1,
          training_done: 1,
          certification: 1,
          certification_passed: 1,
        }),
      },
      { id: PERSON.rizki, counts: certCounts() },
      {
        id: PERSON.staffA,
        counts: certCounts({
          training: 1,
          training_done: 1,
          certification: 1,
          certification_passed: 1,
        }),
      },
      {
        id: PERSON.staffB,
        counts: certCounts({ training: 1, training_planned: 1 }),
      },
    ],
    total: certCounts({
      training: 3,
      training_planned: 1,
      training_done: 2,
      certification: 3,
      certification_passed: 2,
      certification_failed: 1,
    }),
  },
};

/**
 * Oktober 2026. Project dihitung jika ada stage di Oktober atau dibuat di
 * Oktober: open (poc 5 Okt), won (demo 2 Okt), resigned (sizing 15 Okt).
 * Lost tidak (stage 10 Nov, dibuat 21 Sep). Bulan sebelumnya (September):
 * 4 project dibuat di September, jadi projects_handled 4, hanya presentation
 * open (20 Sep), bundle 1, pipeline open + resigned (2, 60.000).
 */
export const EXPECTED_OCT: ExpectedReport = {
  previous_month: "2026-09",
  kpi: {
    projects_handled: 3,
    close_won: 0,
    close_lost: 0,
    poc: 1,
    bundle: 1,
    pipeline_count: 2,
    pipeline_value_idr: 0,
    pipeline_value_usd: 60_000,
    win_rate: null,
  },
  kpi_delta: {
    projects_handled: -1,
    close_won: 0,
    close_lost: 0,
    poc: 1,
    bundle: 0,
    pipeline_count: 0,
    pipeline_value_idr: 0,
    pipeline_value_usd: 0,
    win_rate: null,
  },
  funnel: stageCounts({ demo_solution: 1, sizing: 1, poc: 1 }),
  breakdown: {
    rows: [
      {
        id: PERSON.resign,
        active: false,
        projects_handled: 1,
        stages: stageCounts({ sizing: 1 }),
      },
      {
        id: PERSON.rizki,
        active: true,
        projects_handled: 0,
        stages: stageCounts(),
      },
      {
        id: PERSON.staffA,
        active: true,
        projects_handled: 1,
        stages: stageCounts({ poc: 1 }),
      },
      {
        id: PERSON.staffB,
        active: true,
        projects_handled: 1,
        stages: stageCounts({ demo_solution: 1 }),
      },
    ],
    total: {
      projects_handled: 3,
      stages: stageCounts({ demo_solution: 1, sizing: 1, poc: 1 }),
    },
  },
  weeks: [
    ["2026-10-01", "2026-10-04"],
    ["2026-10-05", "2026-10-11"],
    ["2026-10-12", "2026-10-18"],
    ["2026-10-19", "2026-10-25"],
    ["2026-10-26", "2026-10-31"],
  ],
  series: [
    { id: PERSON.resign, counts: [0, 0, 0, 1, 0] },
    { id: PERSON.rizki, counts: [0, 0, 0, 0, 0] },
    { id: PERSON.staffA, counts: [0, 1, 0, 0, 0] },
    { id: PERSON.staffB, counts: [0, 0, 0, 0, 0] },
  ],
  cert_recap: {
    rows: [
      {
        id: PERSON.resign,
        counts: certCounts({ certification: 1, certification_passed: 1 }),
      },
      { id: PERSON.rizki, counts: certCounts() },
      {
        id: PERSON.staffA,
        counts: certCounts({ training: 1, training_done: 1 }),
      },
      { id: PERSON.staffB, counts: certCounts() },
    ],
    total: certCounts({
      training: 1,
      training_done: 1,
      certification: 1,
      certification_passed: 1,
    }),
  },
};

/**
 * November 2026. Hanya stage di November: close_won (won, 3 Nov) dan
 * close_lost (lost, 10 Nov). Selisih terhadap Oktober (EXPECTED_OCT.kpi);
 * win_rate selisih null karena win_rate Oktober null.
 */
export const EXPECTED_NOV: ExpectedReport = {
  previous_month: "2026-10",
  kpi: {
    projects_handled: 2,
    close_won: 1,
    close_lost: 1,
    poc: 0,
    bundle: 0,
    pipeline_count: 0,
    pipeline_value_idr: 0,
    pipeline_value_usd: 0,
    win_rate: 0.5,
  },
  kpi_delta: {
    projects_handled: -1,
    close_won: 1,
    close_lost: 1,
    poc: -1,
    bundle: -1,
    pipeline_count: -2,
    pipeline_value_idr: 0,
    pipeline_value_usd: -60_000,
    win_rate: null,
  },
  funnel: stageCounts({ close_won: 1, close_lost: 1 }),
  breakdown: {
    rows: [
      {
        id: PERSON.resign,
        active: false,
        projects_handled: 0,
        stages: stageCounts(),
      },
      {
        id: PERSON.rizki,
        active: true,
        projects_handled: 1,
        stages: stageCounts({ close_lost: 1 }),
      },
      {
        id: PERSON.staffA,
        active: true,
        projects_handled: 0,
        stages: stageCounts(),
      },
      {
        id: PERSON.staffB,
        active: true,
        projects_handled: 1,
        stages: stageCounts({ close_won: 1 }),
      },
    ],
    total: {
      projects_handled: 2,
      stages: stageCounts({ close_won: 1, close_lost: 1 }),
    },
  },
  weeks: [
    ["2026-11-01", "2026-11-01"],
    ["2026-11-02", "2026-11-08"],
    ["2026-11-09", "2026-11-15"],
    ["2026-11-16", "2026-11-22"],
    ["2026-11-23", "2026-11-29"],
    ["2026-11-30", "2026-11-30"],
  ],
  series: [
    { id: PERSON.resign, counts: [0, 0, 0, 0, 0, 0] },
    { id: PERSON.rizki, counts: [0, 0, 0, 0, 0, 0] },
    { id: PERSON.staffA, counts: [0, 1, 0, 0, 0, 0] },
    { id: PERSON.staffB, counts: [0, 1, 0, 0, 0, 0] },
  ],
  cert_recap: {
    rows: [
      {
        id: PERSON.resign,
        counts: certCounts({ training: 1, training_done: 1 }),
      },
      { id: PERSON.rizki, counts: certCounts() },
      {
        id: PERSON.staffA,
        counts: certCounts({ certification: 1, certification_passed: 1 }),
      },
      {
        id: PERSON.staffB,
        counts: certCounts({ training: 1, training_planned: 1 }),
      },
    ],
    total: certCounts({
      training: 2,
      training_planned: 1,
      training_done: 1,
      certification: 1,
      certification_passed: 1,
    }),
  },
};

/**
 * Panel "Perlu perhatian", sama untuk semua periode (kondisi saat ini).
 * Hari ini 2026-11-26, stale_days 14, poc_warn_days 30, jendela sertifikasi 90 hari.
 * - Basi: open (stage terakhir 5 Okt, 52 hari) dan resigned (15 Okt, 42 hari).
 *   Won dan lost sudah closed.
 * - POC terlalu lama: open (poc_start 5 Okt, 52 hari).
 * - Sertifikasi segera expired: crt_m0018_4 (1 Des, milik personnel nonaktif)
 *   dan crt_m0018_2 (15 Des).
 */
export const EXPECTED_ATTENTION = {
  stale: [
    {
      id: "prj_m0018_open",
      customer_name: "Bank Contoh",
      owner_id: PERSON.staffA,
      owner_short_name: "StaffA",
      days: 52,
    },
    {
      id: "prj_m0018_resigned",
      customer_name: "Telco Contoh",
      owner_id: PERSON.resign,
      owner_short_name: "Resign",
      days: 42,
    },
  ],
  poc_too_long: [
    {
      id: "prj_m0018_open",
      customer_name: "Bank Contoh",
      owner_id: PERSON.staffA,
      owner_short_name: "StaffA",
      days: 52,
    },
  ],
  expiring_certs: [
    {
      id: "crt_m0018_4",
      personnel_short_name: "Resign",
      name: "Sertifikasi crt_m0018_4",
      expiry: "2026-12-01",
    },
    {
      id: "crt_m0018_2",
      personnel_short_name: "StaffA",
      name: "Sertifikasi crt_m0018_2",
      expiry: "2026-12-15",
    },
  ],
};

/**
 * Daftar sertifikasi (urut tanggal terbaru, lalu nama), semua 6 sertifikasi
 * terlihat, termasuk milik personnel nonaktif. Status expiry pada 2026-11-26.
 */
export const EXPECTED_CERT_LIST = [
  {
    id: "crt_m0018_3",
    personnel: {
      id: PERSON.staffB,
      full_name: "Staff Aktif B",
      short_name: "StaffB",
    },
    issuer: "PearsonVue",
    product: null,
    name: "Sertifikasi crt_m0018_3",
    kind: "training",
    status: "planned",
    date: "2026-11-20",
    expiry: null,
    expiry_status: null,
  },
  {
    id: "crt_m0018_5",
    personnel: {
      id: PERSON.resign,
      full_name: "Staff Resign",
      short_name: "Resign",
    },
    issuer: "PearsonVue",
    product: null,
    name: "Sertifikasi crt_m0018_5",
    kind: "training",
    status: "done",
    date: "2026-11-06",
    expiry: null,
    expiry_status: null,
  },
  {
    id: "crt_m0018_2",
    personnel: {
      id: PERSON.staffA,
      full_name: "Staff Aktif A",
      short_name: "StaffA",
    },
    issuer: "Veeam University Partner",
    product: null,
    name: "Sertifikasi crt_m0018_2",
    kind: "certification",
    status: "pass",
    date: "2026-11-02",
    expiry: "2026-12-15",
    expiry_status: "expiring",
  },
  {
    id: "crt_m0018_4",
    personnel: {
      id: PERSON.resign,
      full_name: "Staff Resign",
      short_name: "Resign",
    },
    issuer: "PearsonVue",
    product: { id: "prd_m0018_old", name: "Produk Lama" },
    name: "Sertifikasi crt_m0018_4",
    kind: "certification",
    status: "pass",
    date: "2026-10-18",
    expiry: "2026-12-01",
    expiry_status: "expiring",
  },
  {
    id: "crt_m0018_1",
    personnel: {
      id: PERSON.staffA,
      full_name: "Staff Aktif A",
      short_name: "StaffA",
    },
    issuer: "PearsonVue",
    product: { id: "prd_m0018_veeam", name: "Veeam" },
    name: "Sertifikasi crt_m0018_1",
    kind: "training",
    status: "done",
    date: "2026-10-08",
    expiry: null,
    expiry_status: null,
  },
  {
    id: "crt_m0018_6",
    personnel: {
      id: PERSON.mgrResign,
      full_name: "Manager Resign",
      short_name: "MgrResign",
    },
    issuer: "AWS Skill Builder",
    product: null,
    name: "Sertifikasi crt_m0018_6",
    kind: "certification",
    status: "failed",
    date: "2026-09-10",
    expiry: null,
    expiry_status: null,
  },
];

/** Panel expiring untuk `withinDays: 90`: urut expiry terdekat. */
export const EXPECTED_EXPIRING_IDS = ["crt_m0018_4", "crt_m0018_2"];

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
