// Tipe bersama browser dan Worker. Agnostik runtime: hanya tipe.

import type { ExpiryStatus } from "./expiry";
import type { ActivityType } from "./schemas/activity";
import type {
  CertificationKind,
  CertificationStatus,
} from "./schemas/certification";
import type { PocDecision, Priority } from "./schemas/project";
import type { StageKey } from "./stages";

export type Role = "staff" | "manager";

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

/** Flag izin untuk UI, dihitung server dari `worker/policy.ts`. */
export type Permissions = {
  manageUsers: boolean;
  manageSettings: boolean;
  manageProducts: boolean;
  manageDivisions: boolean;
  /** Ubah project, stage, aktivitas, dan sertifikasi milik siapa pun. */
  manageAllRecords: boolean;
  /** Rename dan merge customer/sales. */
  mergeMasterData: boolean;
};

/** Respons `GET /api/me`. */
export type MeResponse = {
  actor: Pick<
    Actor,
    "personnelId" | "email" | "fullName" | "shortName" | "role" | "isAdmin"
  >;
  permissions: Permissions;
};

/** Produk ringkas yang ditampilkan di profil personnel. */
export type PersonnelProduct = {
  id: string;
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
  division: { id: string; code: string; name: string };
  created_at: number;
  updated_at: number;
};

/** Project untuk tabel Funnel dan detail. Nilai turunan dihitung server. */
export type ProjectView = {
  id: string;
  customer: { id: string; name: string };
  owner: { id: string; full_name: string; short_name: string };
  sales_person: { id: string; name: string } | null;
  sales_division: { id: string; code: string } | null;
  products: PersonnelProduct[];
  product_ids: string[];
  is_bundle: boolean;
  deal_value_idr: number;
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
  notes: string | null;
  current_stage: StageKey | null;
  is_closed: boolean;
  /** Tanggal stage (dan nanti aktivitas) paling awal. Kosong jika belum ada. */
  first_activity: string | null;
  /** Tanggal stage (dan nanti aktivitas) paling baru, fallback tanggal dibuat. */
  last_update: string;
  /** Hari sejak `last_update` sampai hari ini (Asia/Jakarta). */
  days_since_update: number;
  /** Hari sejak `first_activity` (fallback tanggal dibuat) sampai hari ini. */
  aging_card: number;
  /** Hari sejak `poc_start` sampai `poc_end` atau hari ini. Null jika POC belum mulai. */
  aging_poc: number | null;
  /** Project open dan `days_since_update` melewati `stale_days`. */
  is_stale: boolean;
  /** POC aktif dan `aging_poc` melewati `poc_warn_days`. */
  is_poc_too_long: boolean;
  /** Actor boleh mengubah dan menghapus project ini. */
  can_edit: boolean;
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

/** Detail satu project: `ProjectView` plus riwayat stage terbaru di atas. */
export type ProjectDetailView = ProjectView & {
  stages: ProjectStageView[];
};

/** Respons `GET /api/projects`. */
export type ProjectListResponse = {
  items: ProjectView[];
  total: number;
  page: number;
  page_size: number;
};

/** Settings non-rahasia yang bisa dibaca semua pengguna login. */
export type SettingsView = {
  /** Project open dengan Days Since Update di atas nilai ini ditandai basi. */
  stale_days: number;
  /** POC aktif dengan Aging POC di atas nilai ini ditandai terlalu lama. */
  poc_warn_days: number;
};

/** Hasil find-or-create: `created = false` jika entri lama dipakai. */
export type FindOrCreateResult<T> = { item: T; created: boolean };

/** Profil personnel untuk daftar Tim dan respons create/update. */
export type PersonnelView = {
  id: string;
  email: string;
  full_name: string;
  short_name: string;
  title: string | null;
  role: Role;
  is_admin: boolean;
  active: boolean;
  /** `true` jika personnel sudah tertaut ke akun login (email tidak bisa diubah). */
  linked: boolean;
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
  personnel: { id: string; full_name: string; short_name: string };
  project: { id: string; customer_name: string } | null;
  type: ActivityType;
  /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta). */
  date: string;
  summary: string;
  source: "manual" | "ai";
  evidence: EvidenceView[];
  /** Actor boleh mengubah dan menghapus aktivitas ini. */
  can_edit: boolean;
  created_at: number;
  updated_at: number;
};

/** Respons `GET /api/activities`. */
export type ActivityListResponse = {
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
  created_at: number;
  updated_at: number;
};

/** Respons `GET /api/certifications`. */
export type CertificationListResponse = {
  items: CertificationView[];
};
