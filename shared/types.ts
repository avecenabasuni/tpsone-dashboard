// Tipe bersama browser dan Worker. Agnostik runtime: hanya tipe.

import type { AiProviderKind } from "./ai-provider";
import type { DealType } from "./deal-fields";
import type { ExpiryStatus } from "./expiry";
import type { FunnelStatus } from "./funnel-status";
import type { OrgReach, Role } from "./org";
import type {
  CertificationKind,
  CertificationStatus,
} from "./schemas/certification";
import type {
  DealCurrency,
  PocDecision,
  PocResult,
  Priority,
} from "./schemas/project";
import type { SuggestionStatus } from "./schemas/suggestion";
import type { StageKey } from "./stages";
import type { TeamDivision, TenantDivision } from "./tenant";

export type { Role };

/**
 * Jangkauan organisasi actor untuk satu request, disusun `withSession`.
 * `subordinateIds` = semua bawahan (langsung dan tidak langsung), tanpa actor.
 */
export type OrgScope = {
  reach: OrgReach;
  subordinateIds: readonly string[];
};

/**
 * Identitas pengguna yang sedang bertindak, dibentuk server dari session
 * Better Auth dan baris `personnel`. Input klien atau AI tidak pernah
 * menentukan actor.
 */
export type Actor = {
  personnelId: string;
  userId: string;
  email: string;
  fullName: string;
  shortName: string;
  role: Role;
  isAdmin: boolean;
};

/** Identitas ringkas satu Tenant (tim). */
export type TenantRef = { id: string; name: string };

/** Satu divisi di `ReportSummary.by_division`. */
export type ReportDivisionRow = {
  division: TenantDivision;
  /** Tenant terpilih di divisi ini, urut nama. */
  tenants: TenantRef[];
  /** Personnel aktif (unik, semua role) yang menjadi anggota Tenant divisi ini. */
  members: number;
  /** Project open tanpa update melewati batas hari (kondisi saat ini). */
  stale: number;
  kpi: ReportKpi;
  trend: { month: string; kpi: ReportKpi }[];
};

/** Satu Tenant di halaman pengelolaan Tenant (Admin_Global, Req 1.5). */
export type TenantView = TenantRef & {
  division: TenantDivision;
  status: "active" | "archived";
  /** Epoch ms, `null` jika Tenant aktif. */
  archived_at: number | null;
  /** Jumlah keanggotaan aktif. */
  active_member_count: number;
};

/** `TenantView` dari API Rust, yang juga mengenal divisi Marketing. */
export type TeamView = Omit<TenantView, "division"> & {
  division: TeamDivision;
};

/** Pratinjau aktifkan kembali Tenant diarsip (Req 16.6), read-only. */
export type ReactivationPreview = {
  tenant: TenantRef & { status: "archived" | "active" };
  /** Staff yang keanggotaannya akan dinonaktifkan (Req 16.9). */
  deactivations: {
    personnel: { id: string; full_name: string; short_name: string };
    /** Tenant aktif lain tempat ia aktif. */
    active_in: TenantRef;
    /** Project open miliknya di Tenant ini. */
    open_projects: number;
  }[];
};

/** Pratinjau hapus permanen Tenant (Req 17.2), read-only. */
export type TenantDeletePreview = {
  tenant: TenantRef;
  status: "active" | "archived";
  /** Jumlah baris yang akan terhapus. `projects` termasuk project soft delete. */
  counts: {
    projects: number;
    activities: number;
    products: number;
    memberships: number;
    project_stages: number;
    evidence: number;
    personnel_products: number;
    audit_log: number;
    project_comments: number;
    project_attachments: number;
    /** Hanya untuk tim Marketing. */
    kpis?: number;
  };
  retention_note: string;
};

/**
 * Satu keanggotaan di halaman Settings > Tim (Admin_Global). Produk dibatasi
 * produk Tenant itu yang dipegang personnel.
 */
export type TenantMemberView = {
  personnel: {
    id: string;
    email: string;
    full_name: string;
    short_name: string;
    role: Role;
    /** Status personnel (resign = false). */
    active: boolean;
  };
  active: boolean;
  is_tenant_admin: boolean;
  product_ids: string[];
  products: { id: string; name: string; color: string; active: boolean }[];
  created_at: number;
  updated_at: number;
};

/** Peran actor di satu Tenant. `none` = bukan Anggota aktif. */
export type TenantRole = "none" | "member" | "tenant_admin";

/** Scope Tenant actor untuk satu request, disusun `withSession`. */
export type TenantScope = {
  /** Tenant_Akses: Tenant aktif yang boleh dipilih actor, urut nama. */
  access: TenantRef[];
  /** Pilihan_Tenant request ini. Subset `access`. Kosong hanya jika `access` kosong. */
  selected: string[];
  /** Keanggotaan aktif actor di Tenant aktif (tanpa Tenant diarsip). */
  memberships: { tenantId: string; isTenantAdmin: boolean }[];
  /**
   * Divisi tiap Tenant di `access`. Opsional supaya konteks buatan (tes,
   * skrip) tidak wajib mengisinya; ID yang tidak ada dianggap TPS.
   */
  divisions?: Record<string, TenantDivision>;
};

/** Flag izin untuk UI, dihitung server dari `worker/policy.ts`. */
export type Permissions = {
  manageUsers: boolean;
  manageSettings: boolean;
  manageProducts: boolean;
  manageDivisions: boolean;
  /**
   * Mencatat dan mengubah project, stage, aktivitas, dan sertifikasi milik
   * bawahan (punya bawahan di struktur organisasi, atau admin).
   */
  manageTeamRecords: boolean;
  /** Rename dan merge customer/sales. */
  mergeMasterData: boolean;
  /** Lihat daftar saran dan ubah statusnya. */
  manageSuggestions: boolean;
  /** Menu API: provider AI (OpenAI-compatible, Anthropic). Khusus admin. */
  manageAiProviders: boolean;
};

/** Satu Tenant di Tenant_Akses beserta peran dan flag izin actor di Tenant itu. */
export type TenantAccessView = TenantRef & {
  /** Divisi Tenant, untuk pengelompokan di pemilih tim dan laporan. */
  division: TeamDivision;
  /** Peran actor di Tenant itu. Admin_Global yang bukan Anggota: `none`. */
  role: TenantRole;
  /** `canManageTenantRecords`: kelola master data Tenant itu. */
  manage_records: boolean;
  /** `canManageProducts`: kelola produk dan penugasan produk Tenant itu. */
  manage_products: boolean;
  /** `canAddProduct`: tambah produk baru ke katalog Tenant itu. */
  add_products: boolean;
  /** `canCreateInTenant`: tambah data di Tenant itu. */
  can_create: boolean;
};

/** Respons `GET /api/me`. */
export type MeResponse = {
  actor: Pick<
    Actor,
    "personnelId" | "email" | "fullName" | "shortName" | "role" | "isAdmin"
  >;
  /**
   * `manageProducts` bernilai true jika berlaku di minimal satu Tenant
   * terpilih. Tombol per baris memakai `can_edit` dari
   * server atau flag per Tenant di `tenants.access`.
   */
  permissions: Permissions & {
    /** Kelola Tenant dan keanggotaan (Admin_Global). Dipakai UI di Tahap_2. */
    manageTenants: boolean;
    /** Tambah tipe aktivitas (Admin_Global, Req 5.7). */
    manageActivityTypes: boolean;
  };
  tenants: {
    access: TenantAccessView[];
    /** Pilihan tersimpan setelah dibersihkan (Req 9.4, 9.5). Kosong jika access kosong. */
    selected: string[];
  };
  /** Posisi actor di struktur organisasi, untuk membatasi pilihan di form. */
  org: {
    /** Semua bawahan (langsung dan tidak langsung). Admin: kosong. */
    subordinate_ids: string[];
  };
};

/** Produk ringkas yang ditampilkan di profil personnel. */
export type PersonnelProduct = {
  id: string;
  brand_key?: string;
  name: string;
  color: string;
  active: boolean;
};

/** Produk untuk master data dan pilihan form. */
export type ProductView = {
  id: string;
  name: string;
  color: string;
  active: boolean;
  /** Tenant pemilik produk. */
  tenant: TenantRef;
  /** Kunci brand: sama untuk semua ejaan dan nama lain, di tim mana pun. */
  brand_key?: string;
  created_at: number;
  updated_at: number;
};

/** Divisi penjualan (ERI, CI, FSI, ISD, CME). */
export type DivisionView = {
  id: string;
  code: string;
  name: string;
  active: boolean;
};

/** Customer untuk combobox dan master data. */
export type CustomerView = {
  id: string;
  name: string;
  normalized_name: string;
  created_at: number;
  updated_at: number;
};

/** Sales beserta divisinya. */
export type SalesPersonView = {
  id: string;
  name: string;
  normalized_name: string;
  /** Diisi admin. Tidak dikirim bila belum ada. */
  email?: string;
  division: { id: string; code: string; name: string };
  created_at: number;
  updated_at: number;
};

/** Project untuk tabel Funnel dan detail. Nilai turunan dihitung server. */
export type ProjectView = {
  id: string;
  /** Versi saat data dibaca, untuk mendeteksi perubahan oleh pengguna lain. */
  revision?: number;
  project_name?: string | null;
  /** Tenant pemilik project (kolom Tim saat Pilihan_Tenant > 1). */
  tenant: TenantRef;
  customer: { id: string; name: string };
  owner: { id: string; full_name: string; short_name: string };
  sales_person: { id: string; name: string } | null;
  sales_division: { id: string; code: string } | null;
  products: PersonnelProduct[];
  product_ids: string[];
  is_bundle: boolean;
  deal_value: number;
  deal_currency: DealCurrency;
  bant_budget: number;
  bant_authority: number;
  bant_need: number;
  bant_timeline: number;
  bant_total: number;
  /** Dihitung dari Total Score BANT (`bantPriority`). */
  priority: Priority;
  /** Dihitung dari Total Score BANT (`bantPocDecision`). */
  poc_decision: PocDecision;
  poc_start: string | null;
  poc_end: string | null;
  poc_result: PocResult | null;
  notes: string | null;
  current_stage: StageKey | null;
  is_closed: boolean;
  /** Status funnel bersama TPS ↔ PS. */
  funnel_status: FunnelStatus;
  /** Kolom deal ala sheet PS (shared/deal-fields.ts). */
  deal_type: DealType | null;
  /** Bulan target close `YYYY-MM`. */
  target_close_month: string | null;
  distributor: string | null;
  deal_reg: string | null;
  /** Hari terakhir lisensi customer (`YYYY-MM-DD`). */
  license_end?: string | null;
  /** Divisi yang ikut deal ini; lebih dari satu = deal bersama. */
  divisions: ProjectDivisionView[];
  /** Tanggal stage (dan nanti aktivitas) paling awal. Kosong jika belum ada. */
  first_activity: string | null;
  /** Tanggal stage (dan nanti aktivitas) paling baru, fallback tanggal dibuat. */
  last_update: string;
  /** Hari sejak `last_update` sampai hari ini (Asia/Jakarta), atau sampai `closed_on`. */
  days_since_update: number;
  /** Tanggal stage penutup atau tanggal Dropped. Null jika project masih open. */
  closed_on: string | null;
  /**
   * Hari sejak `first_activity` (fallback tanggal dibuat) sampai hari ini, atau
   * sampai `closed_on` jika project sudah closed.
   */
  aging_card: number;
  /** Hari sejak `poc_start` sampai `poc_end` atau hari ini. Null jika POC belum mulai. */
  aging_poc: number | null;
  /** Project open dan `days_since_update` melewati `stale_days`. */
  is_stale: boolean;
  /** POC aktif dan `aging_poc` melewati `poc_warn_days`. */
  is_poc_too_long: boolean;
  /** Actor boleh mengubah project ini (owner/atasan di divisi mana pun yang ikut). */
  can_edit: boolean;
  /** Actor boleh menghapus project ini (hanya divisi asal). */
  can_delete: boolean;
  created_at: number;
  updated_at: number;
};

/** Satu event stage project untuk timeline dan detail. */
export type ProjectStageView = {
  id: string;
  stage: StageKey;
  /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta). */
  date: string;
};

/** Satu divisi (Tenant) yang ikut sebuah deal, dengan owner-nya. */
export type ProjectPartnerOption = {
  tenant_id: string;
  tenant_name: string;
  division: TenantDivision;
  owner_id: string;
  full_name: string;
};

export type ProjectDivisionView = {
  tenant: TenantRef;
  division: TenantDivision;
  owner: { id: string; full_name: string; short_name: string };
  /** Divisi asal project (`projects.tenant_id`). */
  is_origin: boolean;
  /** Actor boleh melepas divisi ini dari deal (bukan asal, deal masih open). */
  can_leave: boolean;
};

/** Deal di divisi lain yang cocok untuk digabung saat membuat project. */
export type ProjectLinkCandidate = {
  id: string;
  project_name?: string | null;
  tenant: TenantRef;
  division: TenantDivision;
  owner_short_name: string;
  funnel_status: FunnelStatus;
  /** Nama produk yang sama dengan produk project baru. */
  products: string[];
  created_at: number;
};

/** Respons `POST /api/projects`: `joined` = bergabung ke deal yang ada. */
export type ProjectCreateResponse = ProjectView & { joined: boolean };

/** Detail satu project: `ProjectView` plus riwayat stage terbaru di atas. */
export type ProjectDetailView = ProjectView & {
  stages: ProjectStageView[];
  quotation_sent_on?: string | null;
  legacy_renewal?: boolean;
  renewal_entries?: ProjectService[];
};

/** Periode milik project atau layanan yang masih menunggu periode baru. */
export type ProjectService = {
  id: string;
  revision: number;
  kind:
    | "principal"
    | "jsl"
    | "license"
    | "subscription"
    | "managed_services"
    | "other";
  product: string;
  product_id: string;
  contract_number: string | null;
  pending: boolean;
  ends_on: string;
  starts_on: string | null;
  amount: number | null;
  full_value: boolean;
  initial: boolean | null;
  locked: boolean;
};

/** Respons `GET /api/projects`. */
export type ProjectListResponse = {
  items: ProjectView[];
  total: number;
  page: number;
  page_size: number;
};

/** Ambang aging yang bisa dibaca semua pengguna login. */
export type PublicSettingsView = {
  /** Project open dengan Days Since Update di atas nilai ini ditandai basi. */
  stale_days: number;
  /** POC aktif dengan Aging POC di atas nilai ini ditandai terlalu lama. */
  poc_warn_days: number;
};

/** Semua settings. Bagian AI hanya dikirim ke admin (`GET /api/settings`). */
export type SettingsView = PublicSettingsView & {
  /** ID model OpenRouter. Null jika admin belum memilih. */
  ai_model: string | null;
  /** Batas pesan AI per orang per hari. */
  ai_daily_limit: number;
  /** Hanya rute OpenRouter dengan Zero Data Retention. */
  ai_zdr_only: boolean;
};
/** Provider AI di menu API. API key tidak pernah dikirim; hanya `api_key_hint`. */
export type AiProviderView = {
  id: string;
  name: string;
  kind: AiProviderKind;
  base_url: string | null;
  /** Empat karakter terakhir API key, mis. "…a1b2". */
  api_key_hint: string;
  model: string;
  updated_at: number;
  /** Urutan failover (1 = utama), atau null bila nonaktif. */
  priority: number | null;
};

/** Respons `GET /api/ai-providers`. */
export type AiProvidersResponse = {
  /** Provider: yang aktif sesuai urutan failover dulu, lalu yang nonaktif. */
  providers: AiProviderView[];
  /**
   * Provider bawaan server (OpenRouter) dan model yang dipilih. `fallback` =
   * dipakai sebagai cadangan terakhir (selalu dipakai bila tidak ada provider
   * aktif).
   */
  builtin: { configured: boolean; model: string | null; fallback: boolean };
};

/** Hasil tes koneksi provider: daftar model (maks. 100) bila berhasil. */
export type AiProviderTestResult = {
  ok: boolean;
  message: string;
  models: string[];
};

/** Hasil pratinjau satu baris import Funnel. */
export type ImportRowResult = {
  /** Nomor baris data di file (0 = baris pertama setelah judul kolom). */
  index: number;
  /** new = project baru, match = cocok dengan project yang ada, error = tidak bisa diimpor. */
  status: "new" | "match" | "error";
  errors: string[];
  /** Catatan yang tidak menggagalkan baris (mis. customer baru dibuat). */
  notes: string[];
  match: { id: string; customer_name: string; owner_short_name: string } | null;
  summary: {
    customer: string;
    owner: string;
    products: string[];
    deal: string;
    stages: string[];
    funnel_status: string | null;
  } | null;
};

export type ImportPreviewResponse = {
  rows: ImportRowResult[];
  counts: { new: number; match: number; error: number };
};

export type ImportCommitResult = {
  index: number;
  status: "created" | "updated" | "skipped" | "error";
  project_id: string | null;
  message: string | null;
};

export type ImportCommitResponse = { results: ImportCommitResult[] };

/** Hasil find-or-create: `created = false` jika entri lama dipakai. */
export type FindOrCreateResult<T> = { item: T; created: boolean };

/** Keanggotaan personnel di satu Tenant (Req 9.8). */
export type PersonnelMembership = {
  tenant: TenantRef;
  active: boolean;
  is_tenant_admin: boolean;
};

/** Profil personnel untuk daftar Tim dan respons create/update. */
export type PersonnelView = {
  whatsapp_number?: string | null;
  id: string;
  email: string;
  full_name: string;
  short_name: string;
  title: string | null;
  role: Role;
  /** Sama dengan `role === "admin"`; dipertahankan untuk kompatibilitas klien. */
  is_admin: boolean;
  /** Atasan langsung, atau `null`. */
  supervisor_id: string | null;
  active: boolean;
  /** `true` jika personnel sudah tertaut ke akun login (email tidak bisa diubah). */
  linked: boolean;
  /**
   * Keanggotaan di Tenant pada Pilihan_Tenant request (semua Tenant untuk
   * `?scope=all`). `product_ids` dan `products` dibatasi Tenant yang sama.
   */
  memberships: PersonnelMembership[];
  product_ids: string[];
  products: PersonnelProduct[];
  created_at: number;
  updated_at: number;
};

/** Bukti aktivitas. Untuk `link` hanya `url` yang terisi. */
export type EvidenceView = {
  id: string;
  kind: "gmail" | "calendar" | "link";
  url: string | null;
  subject: string | null;
  from_addr: string | null;
  occurred_at: number | null;
  snippet: string | null;
};

/** Aktivitas untuk halaman Aktivitas dan timeline project. */
export type ActivityView = {
  id: string;
  project_id?: string | null;
  project_name?: string | null;
  personnel: { id: string; full_name: string; short_name: string };
  type: { id: string; name: string };
  /** Tenant pemilik aktivitas (kolom Tim saat Pilihan_Tenant > 1). */
  tenant: TenantRef;
  /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta). */
  date: string;
  summary: string;
  source: "manual" | "ai" | "gmail" | "calendar" | "whatsapp";
  evidence: EvidenceView[];
  /** Actor boleh mengubah dan menghapus aktivitas ini. */
  can_edit: boolean;
  created_at: number;
  updated_at: number;
};

/** Tipe aktivitas (master data, `GET /api/activity-types`). */
export type ActivityTypeView = {
  id: string;
  name: string;
  normalized_name: string;
};

/** Respons `GET /api/activities`. */
export type ActivityListResponse = {
  has_more?: boolean;
  items: ActivityView[];
};

/** Training atau sertifikasi untuk tabel dan form. */
export type CertificationView = {
  id: string;
  personnel: { id: string; full_name: string; short_name: string };
  issuer: string;
  product: { id: string; name: string } | null;
  name: string;
  kind: CertificationKind;
  status: CertificationStatus;
  /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta). */
  date: string;
  expiry: string | null;
  /** Null jika expiry kosong. */
  expiry_status: ExpiryStatus | null;
  /** Actor boleh mengubah dan menghapus data ini. */
  can_edit: boolean;
  /**
   * Tenant terpilih tempat sertifikasi ini terlihat: Tenant aktif pemilik,
   * atau Tenant Keanggotaan_Terakhir untuk pemilik nonaktif. Urut nama.
   */
  tenants: TenantRef[];
  created_at: number;
  updated_at: number;
};

/** Respons `GET /api/certifications`. */
export type CertificationListResponse = {
  items: CertificationView[];
  has_more?: boolean;
};

/** Identitas personnel untuk tabel laporan. */
export type ReportPersonnel = {
  id: string;
  short_name: string;
  full_name: string;
  active: boolean;
};

/** Nilai KPI satu periode. `win_rate` null jika Close Won + Close Lost = 0. */
export type ReportKpi = {
  projects_handled: number;
  close_won: number;
  close_lost: number;
  poc: number;
  bundle: number;
  pipeline_count: number;
  /**
   * Total deal value project open per mata uang: `idr` untuk project bermata
   * uang Rupiah, `usd` untuk project bermata uang USD. Tidak pernah dijumlahkan.
   */
  pipeline_value_idr: number;
  pipeline_value_usd: number;
  win_rate: number | null;
};

/** Satu baris breakdown per TPS. `stages` berisi jumlah project per stage. */
export type ReportBreakdownRow = {
  personnel: ReportPersonnel;
  projects_handled: number;
  stages: Record<StageKey, number>;
};

/** Baris breakdown per pasangan (Tenant, personnel) (Req 10.3). */
export type ReportTenantBreakdownRow = Omit<ReportBreakdownRow, "personnel"> & {
  personnel: ReportPersonnel & {
    /**
     * True jika personnel aktif dan Anggota aktif Tenant baris ini. False jika
     * baris muncul karena data di Tenant itu (misal staff yang pindah tim).
     */
    active_member: boolean;
  };
  tenant: TenantRef;
};

/** Angka rekap training dan sertifikasi per TPS (juga dipakai baris total). */
export type ReportCertCounts = {
  personnel: ReportPersonnel;
  training: number;
  certification: number;
  training_planned: number;
  training_done: number;
  certification_planned: number;
  certification_passed: number;
  certification_failed: number;
  ongoing: number;
};

/** Satu baris rekap training dan sertifikasi per TPS. */
export type ReportCertRow = ReportCertCounts & {
  /** Tenant terpilih tempat sertifikasi pemilik terlihat. Urut nama. */
  tenants: TenantRef[];
};

/** Project yang masuk panel "Perlu perhatian". `days` = hari basi atau aging POC. */
export type ReportAttentionProject = {
  id: string;
  customer_name: string;
  owner_id: string;
  owner_short_name: string;
  days: number;
};

/** Sertifikasi yang masuk panel "Perlu perhatian". */
export type ReportAttentionCert = {
  id: string;
  personnel_short_name: string;
  name: string;
  expiry: string;
};

/** Respons `GET /api/reports/summary`. Semua angka mengikuti Metric Definitions. */
export type ReportSummary = {
  /** `ALL` atau `YYYY-MM`. */
  month: string;
  /** Bulan sebelumnya (`YYYY-MM`) untuk selisih. Null jika `month` ALL. */
  previous_month: string | null;
  kpi: ReportKpi;
  /** Nilai bulan terpilih dikurangi bulan sebelumnya. Null jika `month` ALL. */
  kpi_delta: ReportKpi | null;
  /**
   * KPI 6 bulan berurutan naik yang berakhir di bulan terpilih (bulan berjalan
   * jika `month` ALL), dengan definisi metrik yang sama. Pipeline memakai
   * status project saat ini, jadi angka Pipeline bulan lalu adalah perkiraan.
   */
  trend: { month: string; kpi: ReportKpi }[];
  funnel: { stage: StageKey; label: string; count: number }[];
  /**
   * KPI per Tenant, hanya saat Pilihan_Tenant > 1 (urut nama Tenant). KPI
   * gabungan di `kpi` sama dengan jumlah nilai ini, kecuali Win Rate yang
   * dihitung ulang dari Close Won dan Close Lost gabungan (Req 10.2 sampai 10.4).
   */
  by_tenant: { tenant: TenantRef; kpi: ReportKpi }[] | null;
  /**
   * Performa per divisi (TPS, PS), hanya saat Tenant terpilih mencakup lebih
   * dari satu divisi; urutan TPS lalu PS. KPI dihitung dari project semua
   * Tenant divisi itu (Win Rate dihitung ulang), tren memakai bulan yang sama
   * dengan `trend`.
   */
  by_division: ReportDivisionRow[] | null;
  breakdown: {
    rows: ReportTenantBreakdownRow[];
    total: ReportBreakdownRow;
  };
  productivity: {
    /** Rentang tiap minggu (Senin–Minggu), dipotong ke batas bulan jika `month` bukan ALL. Urut naik. */
    weeks: { start: string; end: string }[];
    series: { personnel_id: string; short_name: string; counts: number[] }[];
  };
  cert_recap: { rows: ReportCertRow[]; total: ReportCertCounts };
  attention: {
    stale: ReportAttentionProject[];
    poc_too_long: ReportAttentionProject[];
    expiring_certs: ReportAttentionCert[];
  };
};

/** Satu saran di halaman Saran (admin). */
export type SuggestionView = {
  id: string;
  title: string;
  body: string;
  status: SuggestionStatus;
  implemented_version: string | null;
  author: { id: string; full_name: string; short_name: string };
  /**
   * Tenant pengirim saat saran dikirim (Req 14.2). Nama dari Tenant yang masih
   * ada, fallback ke nama di snapshot jika Tenant sudah dihapus.
   */
  sender_tenants: TenantRef[];
  created_at: number;
  updated_at: number;
};

/** Saran yang sudah diterapkan, untuk halaman Changelog. Tanpa pengirim dan isi. */
export type ImplementedSuggestionView = {
  id: string;
  title: string;
  implemented_version: string;
};

/** Target satu produk/principal untuk satu tahun dan mata uang. */
export type ProductTargetView = {
  id: string;
  product_name: string;
  year: number;
  currency: DealCurrency;
  q1: number;
  q2: number;
  q3: number;
  q4: number;
  /** Jumlah keempat kuartal. */
  total: number;
  updated_at: number;
};

/** Target Hoshin Plan dari API Rust: per bulan, dengan realisasi dan FY principal. */
export type TargetView = ProductTargetView & {
  /** Target Januari sampai Desember; kuartal dihitung dari sini. */
  months: number[];
  /** Realisasi Januari sampai Desember dari laporan DQ. */
  actuals: number[];
  tier: number | null;
  /** Bulan pertama tahun fiskal principal (`YYYY-MM`). */
  fy_start: string | null;
  /** Realisasi YTD versi principal, `null` bila belum diisi. */
  principal_ytd: number | null;
  previous_actual: number | null;
  aliases: string[];
  /** Kurs khusus brand ini, `null` = ikut kurs tahunan. */
  usd_idr_rate: number | null;
};

/** Respons `GET /api/targets`. */
export type TargetsResponse = {
  items: TargetView[];
  /** Kurs perencanaan tahun itu; tanpa kurs, IDR dan USD tidak dijumlahkan. */
  usd_idr_rate: number | null;
};

/** Orang di tim Marketing yang bisa menjadi PIC. */
export type KpiPersonRef = {
  id: string;
  full_name: string;
  short_name: string;
};

/** Capaian satu KPI di satu bulan. Bulan tanpa baris berarti belum dilaporkan. */
export type KpiResult = {
  /** 1 = Januari. */
  month: number;
  value: number;
  note: string;
  evidence: string[];
  updated_at: number;
  updated_by: string | null;
};

/** Satu KPI di Hoshin Plan Marketing. */
export type KpiView = {
  id: string;
  tenant_id: string;
  year: number;
  code: string;
  /** Kode KPI atau objective di atasnya; objective bisa tidak ada di rencana. */
  parent_code: string | null;
  position: number;
  category: string;
  objective: string;
  goal: string;
  title: string;
  measurement: string;
  unit: string;
  /** `name` dari file; akun kosong bila belum dihubungkan. */
  pic: {
    name: string;
    id: string | null;
    full_name: string | null;
    short_name: string | null;
  };
  /** Target per bulan, Januari sampai Desember. */
  months: number[];
  results: KpiResult[];
  /** Pengguna ini boleh mengisi capaiannya. */
  editable: boolean;
};

/** Respons `GET /api/kpis`. Kosong untuk orang di luar Marketing. */
export type KpisResponse = {
  /** Tahun yang punya rencana. */
  years: number[];
  teams: (TenantRef & { people: KpiPersonRef[] })[];
  items: KpiView[];
};

/** Close Won satu brand per bulan, Januari sampai Desember. */
export type MonthlyWonItem = { name: string; idr: number[]; usd: number[] };

/** Respons `GET /api/reports/monthly-won`. */
export type MonthlyWonResponse = { year: number; items: MonthlyWonItem[] };

/** Nilai per mata uang. Hanya digabung lewat kurs target (`usd_idr_rate`). */
export type MoneyPair = { idr: number; usd: number };

/** Satu kuartal di insight dashboard. */
export type InsightQuarter = {
  quarter: number;
  /** Close Won yang tanggal penutupnya di kuartal ini. */
  won: MoneyPair;
  /** Deal open dengan target close di kuartal ini, per status funnel. */
  commit: MoneyPair;
  in_funnel: MoneyPair;
  above_funnel: MoneyPair;
  target: MoneyPair;
};

/** Respons `GET /api/reports/insights`. */
export type InsightsResponse = {
  year: number;
  quarter: number;
  /** Kurs perencanaan tahun ini, bila admin mengisinya di Hoshin Plan. */
  usd_idr_rate?: number | null;
  quarters: InsightQuarter[];
  /** Pipeline open per status funnel (seluruh tahun, semua deal open). */
  funnel: {
    status: "above_funnel" | "in_funnel" | "commit";
    count: number;
    value: MoneyPair;
  }[];
  /** Per produk di kuartal terpilih. Deal multi-produk dibagi rata. */
  products: {
    name: string;
    target: MoneyPair;
    won: MoneyPair;
    commit?: MoneyPair;
    forecast: MoneyPair;
  }[];
  /** Komposisi deal open. */
  deal_mix: { type: "new" | "renewal" | "unset"; count: number }[];
  distributors: { name: string; count: number; value: MoneyPair }[];
  /** Close Won kuartal terpilih per pemilik deal. */
  leaderboard: {
    personnel: { id: string; full_name: string; short_name: string };
    won_count: number;
    won: MoneyPair;
    lost_count: number;
    win_rate: number | null;
  }[];
};

/** Satu kandidat import dari Google, menunggu konfirmasi user. */
export type ImportCandidateView = {
  association_revision?: number;
  conflict_code?: string | null;
  review_state?: {
    funnel_revision: number;
    funnel_status: string;
    current_stage: string | null;
  } | null;
  version?: number;
  id: string;
  batch_id: string;
  source: {
    kind: "calendar" | "gmail";
    title: string;
    date: string;
    from: string | null;
    link: string | null;
  };
  target: "activity" | "project" | "certification" | "ignore";
  confidence: number;
  fields: import("./schemas/google-import").ImportFields;
  match: { kind: "project" | "customer"; id: string; label: string } | null;
  status: "pending" | "imported" | "skipped" | "failed";
  result_id: string | null;
  error: string | null;
};

export type ImportBatchView = {
  id: string;
  from: string;
  to: string;
  sources: ("calendar" | "gmail")[];
  item_count: number;
  created_at: number;
  counts: {
    pending: number;
    imported: number;
    skipped: number;
    failed: number;
  };
};

export type ImportBatchDetail = ImportBatchView & {
  candidates: ImportCandidateView[];
};

export type SavedViewView = {
  id: string;
  page: "funnel";
  name: string;
  state: import("./schemas/saved-views").FunnelViewState;
  updated_at: number;
};

/** Hasil bulk edit per deal. */
export type BulkResultItem = { id: string; ok: boolean; error: string | null };

/** Komentar pada deal. */
export type ProjectCommentView = {
  id: string;
  body: string;
  author: { id: string; full_name: string; short_name: string };
  mentions: { id: string; full_name: string }[];
  created_at: number;
  edited: boolean;
  can_edit: boolean;
  can_delete: boolean;
};

/** Nilai satu field di riwayat (ID sudah diganti nama). */
export type HistoryValue = string | number | boolean | null;

/** Satu entri riwayat perubahan deal (dari audit log). */
export type ProjectHistoryEntry = {
  id: string;
  at: number;
  source: "manual" | "ai" | "gmail" | "calendar" | "whatsapp";
  actor: { id: string; short_name: string } | null;
  kind:
    | "created"
    | "updated"
    | "deleted"
    | "stage_added"
    | "stage_changed"
    | "stage_removed"
    | "division_joined"
    | "division_left";
  changes: { field: string; before: HistoryValue; after: HistoryValue }[];
  /** Stage, divisi, atau keterangan singkat yang relevan dengan entri. */
  detail: string | null;
};

/** Lampiran deal. */
export type ProjectAttachmentView = {
  id: string;
  file_name: string;
  content_type: string;
  size: number;
  uploader: { id: string; full_name: string };
  created_at: number;
  can_delete: boolean;
};

/** Jumlah deal dan nilainya. */
export type CountValue = { count: number; value: MoneyPair };

/** Satu brand target dibandingkan dengan katalog produk satu tim. */
export type ProductSyncItem = {
  tenant: { id: string; name: string };
  brand: string;
  status: "new" | "exists" | "inactive";
  /** Nama produk yang sudah ada di tim itu, `null` bila belum ada. */
  product_name: string | null;
};

/** Respons `GET /api/targets/products`. */
export type ProductSyncResponse = { year: number; items: ProductSyncItem[] };

/** Respons `GET /api/projects/summary`: ringkasan semua deal hasil filter Funnel. */
export type FunnelSummary = {
  total: number;
  usd_idr_rate: number | null;
  statuses: ({ status: FunnelStatus } & CountValue)[];
  /** Satu baris per brand. `product_id` dipakai untuk memfilter. */
  products: ({ product_id: string; name: string } & CountValue)[];
};

/** Baris deal di dashboard. */
export type DashboardDeal = {
  id: string;
  customer: string;
  owner: string;
  pics?: { division: TenantDivision; name: string }[];
  products: string[];
  funnel_status: FunnelStatus;
  target_close_month: string | null;
  license_end: string | null;
  deal_reg: string | null;
  value: MoneyPair;
};

export type DashboardPerson = {
  id: string;
  full_name: string;
  short_name: string;
};

/** Respons `GET /api/reports/commercial`: sisi lisensi dan finansial (PS). */
export type CommercialReport = {
  /** Project unik per kategori, kuartal terpilih lalu kuartal sebelumnya. */
  movements?: Record<
    "created" | "increased" | "decreased" | "shifted",
    [number, number]
  >;
  year: number;
  quarter: number;
  usd_idr_rate: number | null;
  kpi: {
    /** Semua deal open saat ini. */
    open: CountValue;
    commit: CountValue;
    /** Open dengan target close di kuartal terpilih. */
    closing: CountValue;
    /** Open dengan target close sebelum bulan ini. */
    overdue: CountValue;
    won: CountValue;
    /** Close Won kuartal sebelumnya. */
    won_previous: CountValue;
    /** Deal open berjenis renewal. */
    renewal: CountValue;
    /** Commit dan In funnel tanpa deal reg. */
    unregistered: CountValue;
  };
  status: ({ status: "above_funnel" | "in_funnel" | "commit" } & CountValue)[];
  mix: ({ type: "new" | "renewal" | "unset" } & CountValue)[];
  distributors: ({ name: string } & CountValue)[];
  /** Lisensi berakhir: lewat (maks. 90 hari), lalu 0-30, 31-60, 61-90 hari ke depan. */
  renewals: ({ bucket: "past" | "30" | "60" | "90" } & CountValue)[];
  closing_deals: DashboardDeal[];
  overdue_deals: DashboardDeal[];
  renewal_deals: DashboardDeal[];
  /** Commit dan In funnel tanpa deal reg. */
  unregistered_deals: DashboardDeal[];
  top_deals: DashboardDeal[];
  /** Dikreditkan ke pemilik di tim yang dipilih, termasuk deal bersama. */
  people: {
    personnel: DashboardPerson;
    open: CountValue;
    commit: CountValue;
    won: CountValue;
    overdue: number;
  }[];
  divisions: {
    division: TenantDivision;
    open: CountValue;
    commit: CountValue;
    won: CountValue;
  }[];
  /** Kelengkapan data deal open. */
  quality: {
    open: number;
    no_value: number;
    no_target_close: number;
    no_deal_type: number;
    no_distributor: number;
    no_deal_reg: number;
  };
};

export type DashboardPoc = {
  id: string;
  customer: string;
  owner: string;
  products: string[];
  start: string;
  end: string | null;
  /** Hari sejak mulai sampai hari ini. */
  days: number;
  /** overdue = lewat tanggal akhir, long = melewati ambang POC, unresolved = selesai tanpa hasil. */
  state: "running" | "overdue" | "long" | "unresolved";
};

/** Respons `GET /api/reports/technical`: sisi teknis (TPS). */
export type TechnicalReport = {
  year: number;
  quarter: number;
  kpi: {
    open: number;
    /** Deal open yang stage-nya tidak berubah melewati ambang. */
    needs_update: number;
    poc_running: number;
    /** overdue + long + unresolved. */
    poc_attention: number;
    poc_success: number;
    poc_failed: number;
    poc_success_previous: number;
    poc_failed_previous: number;
    /** Rata-rata hari POC yang selesai di kuartal ini, `null` bila belum ada. */
    poc_days: number | null;
    poc_days_previous: number | null;
    won: number;
    lost: number;
    won_previous: number;
    lost_previous: number;
    activities: number;
    activities_previous: number;
    certs_expiring: number;
  };
  pocs: DashboardPoc[];
  /** Deal open di tiap stage, dan rata-rata hari sebelum pindah stage (12 bulan terakhir). */
  stages: { stage: StageKey; count: number; avg_days: number | null }[];
  activity_types: { name: string; count: number }[];
  people: {
    personnel: DashboardPerson;
    open: number;
    poc_running: number;
    needs_update: number;
    activities: number;
    certs_expiring: number;
  }[];
  certifications: {
    valid: number;
    expiring: number;
    expired: number;
    expiring_items: {
      id: string;
      name: string;
      issuer: string;
      person: string;
      expiry: string;
    }[];
    /** Per brand: orang dengan sertifikat berlaku, dan deal open brand itu. */
    brands: { name: string; holders: number; expiring: number; open: number }[];
  };
};

/** Jenis notifikasi. Urutan dan nilainya sama dengan `KINDS` di backend/src/notifications.rs. */
/** Deal di balik satu saran atau tindak lanjut. */
export type NextStepDeal = {
  id: string;
  customer: string;
  products: string[];
  can_edit: boolean;
};

/** Langkah yang disarankan AI untuk pengguna yang login. */
export type NextStep = {
  id: string;
  kind: "meeting" | "message" | "task";
  title: string;
  reason: string;
  due: string;
  /** `HH:MM`, hanya untuk meeting. */
  due_time: string | null;
  /** Nama dan alamat dari data RADAR, bukan dari AI. */
  contact: {
    type: "sales" | "customer" | "colleague";
    id: string | null;
    name: string;
    email: string | null;
  } | null;
  subject: string | null;
  message: string | null;
  created_at: number;
  /** Deal sudah berubah sejak saran ini dibuat. */
  outdated: boolean;
  deal: NextStepDeal;
};

/** Tindak lanjut terbuka di deal. */
export type SavedStep = {
  id: string;
  summary: string;
  assignee: string | null;
  deadline: string | null;
  deadline_time: string | null;
  version: number;
  can_edit: boolean;
  deal: NextStepDeal;
};

export type NextSteps = {
  items: NextStep[];
  saved: SavedStep[];
  /** Jumlah deal yang dibaca AI. Hanya setelah membuat saran untuk banyak deal. */
  checked?: number;
};

export const NOTIFICATION_KINDS = [
  "overdue",
  "license",
  "deal_reg",
  "poc",
  "stale",
  "certification",
  "renewal",
  "contract",
  "next_stage",
  "dq",
  "follow_up",
  "assigned",
  "mention",
  "escalation",
  "digest",
  "google",
  "backup",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Satu deal, sertifikat, atau komentar di dalam notifikasi. */
export type NotificationItem = {
  id: string;
  /** Di dalam eskalasi, jenis pengingat aslinya. */
  kind: Exclude<NotificationKind, "escalation" | "digest">;
  /**
   * `license`, `renewal`, dan `certification`: "past" | "30" | "60" | "90".
   * `contract`: tahap jadwal "120" | "90" | "60" | "30".
   * `next_stage`: stage yang disarankan ("poc" | "tech_proposal").
   * `poc`: "soon" | "overdue" | "long" | "unresolved". `google`: "reconnect" bila izin
   * Google perlu dihubungkan ulang. `backup` (khusus admin): "failed" | "late". Selain itu null.
   */
  state: string | null;
  /**
   * `google`: jumlah usulan yang belum ditinjau di satu batch. Null untuk jenis lain dan
   * untuk `state: "reconnect"`.
   */
  count: number | null;
  /** `google`: batch yang dibuka. Null bersama `count`. */
  batch_id: string | null;
  contract?: {
    id: string;
    tenant_id: string;
    customer: string;
    product: string;
    kind: ProjectService["kind"];
  } | null;
  /** Tanggal yang relevan (`YYYY-MM-DD`), atau bulan (`YYYY-MM`) untuk `overdue` dan `dq`.
   * `google`: hari yang dipindai. `backup`: hari backup berhasil terakhir, null bila belum pernah.
   */
  due: string | null;
  project: {
    id: string;
    /** Tim yang harus ada di lingkup data supaya deal ini bisa dibuka. */
    tenant_id: string;
    customer: string;
    products: string[];
  } | null;
  certification: { id: string; name: string; issuer: string } | null;
  /** Pemilik (eskalasi), penulis (mention), atau yang memindahkan deal. */
  person: { id: string; short_name: string; full_name: string } | null;
  excerpt: string | null;
};

/** Jumlah yang perlu perhatian. Kunci yang tidak relevan untuk divisi orang itu tidak dikirim. */
export type DigestCounts = {
  open: number;
  stale: number;
  overdue?: number;
  license?: number;
  deal_reg?: number;
  closing?: number;
  poc?: number;
  certification?: number;
};

/** Ringkasan Senin pagi. */
export type NotificationDigest = {
  /** Senin minggu itu. */
  week: string;
  scope: "self" | "team" | "company";
  counts: DigestCounts;
  last_week: { created: number; won: number; activities: number };
  /** Brand dengan gap terbesar ke target perusahaan, dari Januari sampai `month`. */
  gaps: {
    brand: string;
    currency: "IDR" | "USD";
    target: number;
    actual: number;
    month: number;
  }[];
  people?: { id: string; short_name: string; stale: number; overdue: number }[];
  divisions?: { division: "ps" | "tps"; counts: DigestCounts }[];
};

export type NotificationPriority = "urgent" | "attention" | "info";
export type NotificationView = {
  priority?: NotificationPriority;
  id: string;
  kind: NotificationKind;
  /** Waktu tampil (epoch ms). */
  at: number;
  read_at: number | null;
  snoozed_until: number | null;
  /** Satu item per notifikasi, nol untuk ringkasan. Server lama dapat mengirim kelompok. */
  total: number;
  items: NotificationItem[];
  digest: NotificationDigest | null;
};

export type NotificationList = {
  unread: number;
  snoozed: number;
  items: NotificationView[];
  /** Kirim sebagai `before` untuk halaman berikutnya. */
  next: string | null;
};

/** `GET /api/notifications/preferences`, juga jawaban `PUT`. */
export type NotificationPreferences = {
  muted: NotificationKind[];
  email_digest: boolean;
  email_reminders: boolean;
  /** Server sudah dikonfigurasi untuk mengirim email. Hanya dibaca. */
  email_available: boolean;
};

export type BackupRun = {
  started_at: number;
  finished_at: number;
  state: "ok" | "failed";
  size_bytes: number | null;
  restore_checked: boolean;
  error_code:
    | "dump_failed"
    | "write_failed"
    | "check_create_failed"
    | "restore_failed"
    | "restore_mismatch"
    | null;
};

/** Jadwal otomatis untuk admin (`GET /api/automation`). */
export type AutomationView = {
  /** `false` bila server dijalankan dengan `RADAR_JOBS=off`. */
  enabled: boolean;
  /** Berapa hari sampai pengingat yang tidak ditindak diteruskan ke atasan. */
  escalate_days: number;
  renewal_days: number[];
  renewal_preview: { services: number; new: number };
  /** Batas biaya AI pindai Google otomatis per hari, dalam USD (0 sampai 100). */
  autoscan_daily_usd: number;
  email: {
    configured: boolean;
    queued: number;
    /** Gagal terkirim dalam 7 hari terakhir. */
    failed: number;
    last_sent_at: number | null;
  };
  backup: {
    /** `none`: belum pernah jalan. `late`: backup berhasil terakhir lebih dari 26 jam lalu. */
    state: "none" | "ok" | "late" | "failed";
    last: BackupRun | null;
  };
  jobs: {
    /** `scan` berjalan malam hari dan tidak bisa dijalankan manual. */
    name: "reminders" | "digest" | "scan";
    last: {
      /** Tanggal jadwalnya, atau "manual" bila dijalankan admin. */
      run_key: string;
      state: "running" | "done" | "failed";
      attempts: number;
      started_at: number;
      finished_at: number | null;
    } | null;
  }[];
};

/** Renewal yang siap dibuat, diisi dari deal yang sudah menang. */
export type RenewalDraft = {
  renewal_of: string;
  tenant: { id: string; name: string };
  owner: { id: string; full_name: string; short_name: string };
  customer: { id: string; name: string };
  sales_person: { id: string; name: string } | null;
  sales_division: { id: string; code: string } | null;
  products: { id: string; name: string }[];
  deal_type: "renewal";
  deal_value: number;
  deal_currency: DealCurrency;
  distributor: string | null;
  target_close_month: string;
};

/** Saran untuk satu deal (`GET /api/projects/:id/suggestions`). */
export type ProjectSuggestions = {
  items: (
    | { kind: "renewal"; state: string; due: string }
    | {
        kind: "next_stage";
        state: "poc" | "tech_proposal";
        due: string | null;
      }
  )[];
  /** Null bila tidak ada saran renewal atau actor tidak boleh membuatnya. */
  draft: RenewalDraft | null;
  /** Deal sebelumnya dan deal lanjutannya, bila actor boleh membukanya. */
  renews: RenewalLink | null;
  renewed_by: RenewalLink | null;
};

export type RenewalLink = {
  id: string;
  funnel_status: FunnelStatus;
  license_end: string | null;
};

/** Pindai Google otomatis milik sendiri (`GET`/`PUT /api/google-import/auto`). */
export type GoogleAutoScan = {
  enabled: boolean;
  connected: boolean;
  /** Epoch ms; null sebelum pindai pertama. */
  last_run_at: number | null;
  /** `budget`: batas biaya harian habis, dilanjutkan malam berikutnya. */
  last_state: "ok" | "reconnect" | "failed" | "budget" | null;
};
