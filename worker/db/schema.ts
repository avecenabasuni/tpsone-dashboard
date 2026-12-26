// Tabel aplikasi (Drizzle sqlite).
//
// Konvensi (design.md):
// - Primary key berupa text UUID (`crypto.randomUUID()`); baris seed memakai ID
//   tetap yang mudah dibaca (contoh `psn_rizki_soeharto`).
// - Timestamp berupa integer epoch ms (UTC). Service mengisinya dari `ctx.now`.
// - Boolean berupa integer 0/1 (`mode: "boolean"`).
// - Enum berupa text, divalidasi zod di boundary (SQLite tidak menegakkan enum).
//
// Tabel Better Auth (user, session, account, verification) ada di auth-schema.ts.
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { AI_PROVIDER_KINDS } from "../../shared/ai-provider";
import { DEAL_TYPES } from "../../shared/deal-fields";
import { FUNNEL_STATUSES } from "../../shared/funnel-status";
import { ROLES } from "../../shared/org";
import {
  CERTIFICATION_KINDS,
  CERTIFICATION_STATUSES,
} from "../../shared/schemas/certification";
import { DEAL_CURRENCIES, POC_RESULTS } from "../../shared/schemas/project";
import { STAGE_KEYS } from "../../shared/stages";
import { TENANT_DIVISIONS } from "../../shared/tenant";
import { user } from "./auth-schema";

/**
 * Anggota tim TPS. Dipetakan ke akun Better Auth lewat `userId` saat login
 * pertama. Hanya personnel aktif ber-email `@berca.co.id` yang boleh masuk.
 */
export const personnel = sqliteTable(
  "personnel",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    fullName: text("full_name").notNull(),
    shortName: text("short_name").notNull(),
    title: text("title"),
    /** Jenjang organisasi, lihat `shared/org.ts`. */
    role: text("role", { enum: ROLES }).notNull(),
    /**
     * Legacy: selalu sama dengan `role = 'admin'` sejak migrasi 0020. Ditulis
     * service supaya kueri lama tetap konsisten; keputusan izin memakai `role`.
     */
    isAdmin: integer("is_admin", { mode: "boolean" }).notNull().default(false),
    /** Atasan langsung. Kosong untuk GM, admin, dan personnel tanpa atasan. */
    supervisorId: text("supervisor_id").references(
      (): AnySQLiteColumn => personnel.id,
    ),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
    updatedAt: integer("updated_at")
      .notNull()
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
  },
  (table) => [index("personnel_supervisor_idx").on(table.supervisorId)],
);

export type Personnel = typeof personnel.$inferSelect;
export type NewPersonnel = typeof personnel.$inferInsert;

/**
 * Tenant (tim) pemilik Data_Per_Tenant. Tenant_Pertama `tnt_tps1` ("TPS 1")
 * dibuat migrasi 0018 dan menampung semua data sebelum multi-tenant.
 */
export const tenants = sqliteTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /** Divisi tim (TPS atau PS), untuk pengelompokan di laporan. */
    division: text("division", { enum: TENANT_DIVISIONS })
      .notNull()
      .default("tps"),
    status: text("status", { enum: ["active", "archived"] })
      .notNull()
      .default("active"),
    archivedAt: integer("archived_at"),
    /** Kosong untuk Tenant hasil migrasi. */
    createdBy: text("created_by").references(() => personnel.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("tenants_name_lower_uq").on(sql`lower(${table.name})`),
  ],
);

export type Tenant = typeof tenants.$inferSelect;

/**
 * Keanggotaan personnel di Tenant. Tidak pernah dihapus, kecuali saat Tenant
 * dihapus permanen. `isTenantAdmin` selalu false jika `active` false.
 * `updatedAt` naik monoton per personnel (`membershipStamp`), dipakai untuk
 * menentukan Keanggotaan_Terakhir.
 */
export const tenantMembers = sqliteTable(
  "tenant_members",
  {
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    isTenantAdmin: integer("is_tenant_admin", { mode: "boolean" })
      .notNull()
      .default(false),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.personnelId] }),
    index("tenant_members_personnel_idx").on(table.personnelId, table.active),
    index("tenant_members_tenant_active_idx").on(table.tenantId, table.active),
  ],
);

export type TenantMember = typeof tenantMembers.$inferSelect;

/** Pilihan_Tenant terakhir per personnel. Preferensi tampilan, tanpa audit. */
export const personnelTenantSelections = sqliteTable(
  "personnel_tenant_selections",
  {
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (table) => [primaryKey({ columns: [table.personnelId, table.tenantId] })],
);

/** Divisi penjualan (ERI, CI, FSI, ISD, CME). `name` sama dengan `code` di seed. */
export const salesDivisions = sqliteTable("sales_divisions", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

/**
 * Target penjualan per produk/principal untuk seluruh perusahaan, per tahun
 * dan mata uang, dipecah per kuartal. Produk dicocokkan lewat nama
 * ter-normalisasi (`product_key` = lower(trim(name))) karena katalog produk ada
 * per tim: "Fortinet" di semua tim masuk ke target yang sama.
 */
export const productTargets = sqliteTable(
  "product_targets",
  {
    id: text("id").primaryKey(),
    productKey: text("product_key").notNull(),
    productName: text("product_name").notNull(),
    year: integer("year").notNull(),
    currency: text("currency", { enum: DEAL_CURRENCIES }).notNull(),
    q1: integer("q1").notNull().default(0),
    q2: integer("q2").notNull().default(0),
    q3: integer("q3").notNull().default(0),
    q4: integer("q4").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
    updatedBy: text("updated_by").references(() => personnel.id),
  },
  (table) => [
    uniqueIndex("product_targets_key_year_currency_uq").on(
      table.productKey,
      table.year,
      table.currency,
    ),
    index("product_targets_year_idx").on(table.year),
  ],
);
export type ProductTarget = typeof productTargets.$inferSelect;

/** Produk yang dipegang TPS. Daftarnya dikelola lewat dashboard, tanpa seed. */
export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    color: text("color").notNull().default("#64748b"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
    updatedAt: integer("updated_at")
      .notNull()
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
    /** Lihat catatan `tenant_id` di migrasi 0018 (nullable di DB, wajib di Drizzle). */
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (table) => [
    // Nama produk unik per Tenant tanpa beda huruf besar/kecil (Req 6.2, 6.3).
    uniqueIndex("products_tenant_name_lower_uq").on(
      table.tenantId,
      sql`lower(${table.name})`,
    ),
  ],
);

/** Penugasan produk ke personnel. Relasi many-to-many. */
export const personnelProducts = sqliteTable(
  "personnel_products",
  {
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    assignedAt: integer("assigned_at")
      .notNull()
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (table) => [
    primaryKey({ columns: [table.personnelId, table.productId] }),
    index("personnel_products_tenant_idx").on(
      table.tenantId,
      table.personnelId,
    ),
  ],
);

/**
 * Jejak perubahan data. Setiap create, update, delete, dan merge menulis baris
 * di batch yang sama dengan penulisan datanya (lihat `worker/services/audit.ts`).
 */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorPersonnelId: text("actor_personnel_id")
      .notNull()
      .references(() => personnel.id),
    source: text("source", { enum: ["manual", "ai"] }).notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    // "read" hanya untuk entity google_access (log akses Google).
    action: text("action", {
      enum: ["create", "update", "delete", "merge", "read"],
    }).notNull(),
    changesJson: text("changes_json").notNull(),
    at: integer("at").notNull(),
    /**
     * Tenant terkait entri ini, NULL untuk perubahan global. Sengaja tanpa FK
     * supaya entri penghapusan Tenant tetap bisa menyebut ID yang sudah hilang.
     */
    tenantId: text("tenant_id"),
  },
  (table) => [
    index("audit_log_entity_idx").on(table.entity, table.entityId),
    index("audit_log_tenant_at_idx").on(table.tenantId, table.at),
  ],
);

/**
 * Pengaturan aplikasi dan AI. `value_json` berisi JSON (angka, boolean, atau
 * string) dan nilai defaultnya di-seed di migrasi.
 */
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
  updatedBy: text("updated_by").references(() => personnel.id),
});

/**
 * Provider AI yang diatur admin di menu API: endpoint OpenAI-compatible atau
 * Anthropic. API key disimpan terenkripsi (worker/crypto/secret-box.ts);
 * `api_key_hint` hanya 4 karakter terakhir untuk UI. Provider aktif dipilih
 * lewat app_settings `ai_provider_id` (kosong = OpenRouter bawaan).
 */
export const aiProviders = sqliteTable("ai_providers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: AI_PROVIDER_KINDS }).notNull(),
  baseUrl: text("base_url"),
  apiKeySealed: text("api_key_sealed").notNull(),
  apiKeyHint: text("api_key_hint").notNull(),
  model: text("model").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  updatedBy: text("updated_by").references(() => personnel.id),
});
export type AiProvider = typeof aiProviders.$inferSelect;

export type Product = typeof products.$inferSelect;
export type SalesDivision = typeof salesDivisions.$inferSelect;

/**
 * Customer. Duplikat dicegah lewat `normalized_name` (lihat
 * `shared/normalize.ts`).
 */
export const customers = sqliteTable("customers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull().unique(),
  createdBy: text("created_by")
    .notNull()
    .references(() => personnel.id),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Sales (account manager). Unik per divisi berdasarkan `normalized_name`. */
export const salesPeople = sqliteTable(
  "sales_people",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    divisionId: text("division_id")
      .notNull()
      .references(() => salesDivisions.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => personnel.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("sales_people_normalized_division_uq").on(
      table.normalizedName,
      table.divisionId,
    ),
  ],
);

export type Customer = typeof customers.$inferSelect;
export type SalesPerson = typeof salesPeople.$inferSelect;

/**
 * Project (peluang penjualan) di satu customer dengan satu TPS pemilik.
 * `current_stage` dan `is_closed` adalah cache dari `project_stages` (Task 5),
 * diperbarui di batch yang sama dengan penulisan stage. Total BANT tidak
 * disimpan. Hapus = soft delete (`deleted_at`).
 */
export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    ownerId: text("owner_id")
      .notNull()
      .references(() => personnel.id),
    salesPersonId: text("sales_person_id").references(() => salesPeople.id),
    salesDivisionId: text("sales_division_id").references(
      () => salesDivisions.id,
    ),
    dealValue: integer("deal_value").notNull().default(0),
    dealCurrency: text("deal_currency", { enum: DEAL_CURRENCIES })
      .notNull()
      .default("IDR"),
    bantBudget: integer("bant_budget").notNull().default(0),
    bantAuthority: integer("bant_authority").notNull().default(0),
    bantNeed: integer("bant_need").notNull().default(0),
    bantTimeline: integer("bant_timeline").notNull().default(0),
    pocStart: text("poc_start"),
    pocEnd: text("poc_end"),
    /** Hasil POC yang diisi pengguna. Kosong jika belum ada hasil. */
    pocResult: text("poc_result", { enum: POC_RESULTS }),
    notes: text("notes"),
    currentStage: text("current_stage", { enum: STAGE_KEYS }),
    isClosed: integer("is_closed", { mode: "boolean" })
      .notNull()
      .default(false),
    /**
     * Status funnel bersama TPS ↔ PS (shared/funnel-status.ts). Dijaga
     * sinkron dengan stage oleh `projectCacheStatement`.
     */
    funnelStatus: text("funnel_status", { enum: FUNNEL_STATUSES })
      .notNull()
      .default("above_funnel"),
    createdBy: text("created_by")
      .notNull()
      .references(() => personnel.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // Kolom di bawah ditambah belakangan (migrasi 0025): urutan ini dipakai
    // INSERT ... SELECT saat melepas deal bersama (projects.ts).
    /** Tanggal (Asia/Jakarta) status menjadi Dropped; null bila tidak dropped. */
    droppedOn: text("dropped_on"),
    /** Kolom deal ala sheet PS (shared/deal-fields.ts). Semua opsional. */
    dealType: text("deal_type", { enum: DEAL_TYPES }),
    /** Bulan target close `YYYY-MM`. */
    targetCloseMonth: text("target_close_month"),
    distributor: text("distributor"),
    dealReg: text("deal_reg"),
    projectName: text("project_name"),
  },
  (table) => [
    index("projects_owner_idx").on(table.ownerId),
    index("projects_customer_idx").on(table.customerId),
    index("projects_closed_deleted_idx").on(table.isClosed, table.deletedAt),
    index("projects_tenant_idx").on(
      table.tenantId,
      table.isClosed,
      table.deletedAt,
    ),
  ],
);

/**
 * Divisi (Tenant) yang ikut memegang sebuah project, beserta owner-nya di
 * divisi itu. Satu project bisa dipakai bersama beberapa divisi (contoh TPS dan
 * PS untuk customer + produk yang sama); project terlihat di divisi mana pun
 * yang punya baris di sini.
 *
 * Baris divisi asal (`projects.tenant_id`, owner `projects.owner_id`) dijaga
 * trigger di migrasi 0021: dibuat saat project di-insert dan owner-nya ikut
 * saat `projects.owner_id` berubah. Baris divisi lain ditulis service.
 */
export const projectDivisions = sqliteTable(
  "project_divisions",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => personnel.id),
    joinedAt: integer("joined_at").notNull(),
    joinedBy: text("joined_by").references(() => personnel.id),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.tenantId] }),
    index("project_divisions_tenant_idx").on(table.tenantId),
    index("project_divisions_owner_idx").on(table.ownerId),
  ],
);

export type ProjectDivision = typeof projectDivisions.$inferSelect;

/** Produk sebuah project. Bundle = 2 produk atau lebih. */
export const projectProducts = sqliteTable(
  "project_products",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.productId] }),
    // Dipakai filter produk di Funnel dan pengecekan produk terpakai.
    index("project_products_product_idx").on(table.productId),
    index("project_products_tenant_idx").on(table.tenantId),
  ],
);

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;

/**
 * Riwayat stage project. Satu event per stage per project (unik). Cache
 * `current_stage` dan `is_closed` di `projects` diperbarui di batch yang sama.
 */
export const projectStages = sqliteTable(
  "project_stages",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    stage: text("stage", { enum: STAGE_KEYS }).notNull(),
    /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta), tidak boleh di masa depan. */
    date: text("date").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => personnel.id),
    createdAt: integer("created_at").notNull(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (table) => [
    uniqueIndex("project_stages_project_stage_uq").on(
      table.projectId,
      table.stage,
    ),
    // Paling banyak satu stage penutup per project. Pengaman terakhir bila dua
    // request Close Won dan Close Lost lolos cek service bersamaan.
    uniqueIndex("project_stages_one_close_uq")
      .on(table.projectId)
      .where(sql`stage IN ('close_won', 'close_lost')`),
    index("project_stages_project_idx").on(table.projectId),
    index("project_stages_stage_date_idx").on(table.stage, table.date),
    index("project_stages_tenant_idx").on(
      table.tenantId,
      table.stage,
      table.date,
    ),
  ],
);

export type ProjectStage = typeof projectStages.$inferSelect;

/**
 * Tipe aktivitas (master data). Siapa pun yang login boleh menambah tipe baru
 * lewat find-or-create berdasarkan `normalized_name`. Tipe awal di-seed di
 * migrasi 0016 dengan id sama dengan nilai lama kolom `activities.type`.
 */
export const activityTypes = sqliteTable("activity_types", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull().unique(),
  /** Kosong untuk tipe hasil seed. */
  createdBy: text("created_by").references(() => personnel.id),
  createdAt: integer("created_at").notNull(),
});

export type ActivityType = typeof activityTypes.$inferSelect;

/**
 * Aktivitas TPS di luar Funnel: extra miles, pekerjaan out of scope, dan
 * lainnya. Aktivitas tidak terhubung ke project dan tidak memengaruhi Last
 * Update atau First Activity project.
 */
export const activities = sqliteTable(
  "activities",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    /**
     * Legacy: dulu menautkan aktivitas ke project. Sejak v1.1.0 tidak ditulis
     * atau dibaca lagi. Dibiarkan karena menghapusnya butuh rebuild tabel yang
     * di-FK oleh `evidence`.
     */
    projectId: text("project_id").references(() => projects.id),
    /** Id `activity_types`. Nama kolom tetap `type` (data lama berisi key tipe). */
    typeId: text("type").notNull(),
    /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta), tidak boleh di masa depan. */
    date: text("date").notNull(),
    summary: text("summary").notNull(),
    source: text("source", { enum: ["manual", "ai"] }).notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => personnel.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (table) => [
    index("activities_personnel_date_idx").on(table.personnelId, table.date),
    index("activities_project_date_idx").on(table.projectId, table.date),
    index("activities_tenant_date_idx").on(table.tenantId, table.date),
  ],
);

export type Activity = typeof activities.$inferSelect;

/**
 * Bukti aktivitas: email Gmail, event Calendar, atau link https manual. Konten
 * email/event hanya berisi metadata. Isi email tidak disimpan.
 */
export const evidence = sqliteTable(
  "evidence",
  {
    id: text("id").primaryKey(),
    activityId: text("activity_id").references(() => activities.id),
    projectId: text("project_id").references(() => projects.id),
    kind: text("kind", { enum: ["gmail", "calendar", "link"] }).notNull(),
    /** Header `Message-ID` tanpa `<>`, dipakai untuk membuat link Gmail. */
    gmailMessageIdHeader: text("gmail_message_id_header"),
    gmailId: text("gmail_id"),
    eventId: text("event_id"),
    calendarId: text("calendar_id"),
    url: text("url"),
    fromAddr: text("from_addr"),
    subject: text("subject"),
    occurredAt: integer("occurred_at"),
    /** Maks 500 karakter. */
    snippet: text("snippet"),
    /** Email pemilik mailbox atau kalender asal. */
    sourceMailbox: text("source_mailbox"),
    createdBy: text("created_by")
      .notNull()
      .references(() => personnel.id),
    createdAt: integer("created_at").notNull(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (table) => [
    index("evidence_activity_idx").on(table.activityId),
    index("evidence_project_idx").on(table.projectId),
    index("evidence_tenant_idx").on(table.tenantId),
  ],
);

export type Evidence = typeof evidence.$inferSelect;

/**
 * Training atau sertifikasi milik personnel. `expiry` kosong berarti tidak ada
 * masa berlaku. Status yang diizinkan bergantung pada `kind` (lihat zod di
 * `shared/schemas/certification.ts`).
 */
export const certifications = sqliteTable(
  "certifications",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    issuer: text("issuer").notNull(),
    productId: text("product_id").references(() => products.id),
    name: text("name").notNull(),
    kind: text("kind", { enum: CERTIFICATION_KINDS }).notNull(),
    status: text("status", { enum: CERTIFICATION_STATUSES }).notNull(),
    /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta). */
    date: text("date").notNull(),
    /** Tanggal bisnis `YYYY-MM-DD`, lebih besar dari `date` jika diisi. */
    expiry: text("expiry"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("certifications_personnel_idx").on(table.personnelId),
    index("certifications_expiry_idx").on(table.expiry),
  ],
);

export type Certification = typeof certifications.$inferSelect;

/**
 * Thread chat AI. Hanya pemilik (`personnelId`) yang boleh mengakses.
 * ID dibuat client (UUID) saat pesan pertama dikirim.
 */
export const chatThreads = sqliteTable(
  "chat_threads",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    title: text("title").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("chat_threads_personnel_updated_idx").on(
      table.personnelId,
      table.updatedAt,
    ),
  ],
);

export type ChatThread = typeof chatThreads.$inferSelect;

/** Satu pesan chat. `partsJson` berisi `parts` dari `UIMessage` AI SDK. */
export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => chatThreads.id),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    partsJson: text("parts_json").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("chat_messages_thread_created_idx").on(
      table.threadId,
      table.createdAt,
    ),
  ],
);

export type ChatMessage = typeof chatMessages.$inferSelect;

/**
 * Pemakaian AI per giliran. `threadId` sengaja tanpa FK supaya riwayat biaya
 * tetap ada setelah thread dihapus.
 */
export const aiUsage = sqliteTable(
  "ai_usage",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    threadId: text("thread_id").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    costUsd: real("cost_usd").notNull(),
    at: integer("at").notNull(),
  },
  (table) => [
    index("ai_usage_personnel_at_idx").on(table.personnelId, table.at),
  ],
);

export type AiUsage = typeof aiUsage.$inferSelect;

/**
 * Saran dari pengguna (Task 13.6). Semua login boleh mengirim. Hanya admin
 * yang melihat daftar dan mengubah status. Tidak ada hapus.
 */
export const suggestions = sqliteTable(
  "suggestions",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    title: text("title").notNull(),
    body: text("body").notNull(),
    status: text("status", {
      enum: ["new", "in_review", "implemented", "rejected"],
    })
      .notNull()
      .default("new"),
    /** Versi aplikasi tempat saran diterapkan. Hanya terisi saat status `implemented`. */
    implementedVersion: text("implemented_version"),
    /** Admin terakhir yang mengubah status. Kosong selama status masih `new`. */
    statusUpdatedBy: text("status_updated_by").references(() => personnel.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    /** Snapshot JSON `[{ id, name }]` Pilihan_Tenant pengirim saat mengirim. */
    senderTenantsJson: text("sender_tenants_json"),
  },
  (table) => [
    index("suggestions_status_created_idx").on(table.status, table.createdAt),
  ],
);

export type Suggestion = typeof suggestions.$inferSelect;

/**
 * Import pintar dari Google (Calendar/Gmail) milik user sendiri. Satu batch =
 * satu kali pindai; kandidat menunggu konfirmasi user sebelum disimpan ke
 * Funnel, Aktivitas, atau Sertifikasi lewat service biasa.
 */
export const importBatches = sqliteTable(
  "import_batches",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    fromDate: text("from_date").notNull(),
    toDate: text("to_date").notNull(),
    /** "calendar", "gmail", atau "calendar,gmail". */
    sources: text("sources").notNull(),
    itemCount: integer("item_count").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("import_batches_personnel_idx").on(table.personnelId)],
);

export const IMPORT_SOURCE_KINDS = ["calendar", "gmail"] as const;
export const IMPORT_TARGETS = [
  "activity",
  "project",
  "certification",
  "ignore",
] as const;
export const IMPORT_CANDIDATE_STATUSES = [
  "pending",
  "imported",
  "skipped",
  "failed",
] as const;

export const importCandidates = sqliteTable(
  "import_candidates",
  {
    id: text("id").primaryKey(),
    batchId: text("batch_id")
      .notNull()
      .references(() => importBatches.id),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    sourceKind: text("source_kind", { enum: IMPORT_SOURCE_KINDS }).notNull(),
    /** ID event Calendar atau pesan Gmail. */
    sourceId: text("source_id").notNull(),
    sourceTitle: text("source_title").notNull(),
    /** Tanggal sumber `YYYY-MM-DD` (Asia/Jakarta). */
    sourceDate: text("source_date").notNull(),
    sourceFrom: text("source_from"),
    sourceLink: text("source_link"),
    target: text("target", { enum: IMPORT_TARGETS }).notNull(),
    /** Keyakinan AI 0-100. */
    confidence: integer("confidence").notNull().default(0),
    /** Isian usulan (bentuk tergantung `target`), divalidasi saat disimpan. */
    fieldsJson: text("fields_json").notNull(),
    /** Korelasi ke data yang sudah ada (project/customer), boleh kosong. */
    matchKind: text("match_kind", { enum: ["project", "customer"] }),
    matchId: text("match_id"),
    matchLabel: text("match_label"),
    status: text("status", { enum: IMPORT_CANDIDATE_STATUSES })
      .notNull()
      .default("pending"),
    resultId: text("result_id"),
    error: text("error"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    // Satu sumber hanya sekali per user: pindai ulang tidak menggandakan.
    uniqueIndex("import_candidates_source_uq").on(
      table.personnelId,
      table.sourceKind,
      table.sourceId,
    ),
    index("import_candidates_batch_idx").on(table.batchId),
  ],
);

/** "Jangan sarankan lagi": pengirim email atau judul agenda yang diabaikan. */
export const importIgnores = sqliteTable(
  "import_ignores",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    kind: text("kind", { enum: ["sender", "title"] }).notNull(),
    /** Nilai ter-normalisasi (huruf kecil). */
    value: text("value").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("import_ignores_uq").on(
      table.personnelId,
      table.kind,
      table.value,
    ),
  ],
);

/**
 * Tampilan tersimpan per user (filter, kolom, mode tampilan) untuk halaman
 * seperti Funnel. Hanya milik pembuatnya.
 */
export const savedViews = sqliteTable(
  "saved_views",
  {
    id: text("id").primaryKey(),
    personnelId: text("personnel_id")
      .notNull()
      .references(() => personnel.id),
    page: text("page", { enum: ["funnel"] }).notNull(),
    name: text("name").notNull(),
    /** Filter, kolom tersembunyi, dan mode tampilan (divalidasi zod). */
    stateJson: text("state_json").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("saved_views_owner_page_name_uq").on(
      table.personnelId,
      table.page,
      table.name,
    ),
  ],
);

/**
 * Komentar pada deal. Terlihat oleh siapa pun yang bisa melihat project-nya
 * (termasuk divisi yang bergabung di deal bersama). `mentions_json` = ID
 * personnel yang disebut lewat token `@{id}` di isi komentar.
 */
export const projectComments = sqliteTable(
  "project_comments",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    authorPersonnelId: text("author_personnel_id")
      .notNull()
      .references(() => personnel.id),
    body: text("body").notNull(),
    mentionsJson: text("mentions_json").notNull().default("[]"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
  },
  (table) => [
    index("project_comments_project_idx").on(table.projectId, table.createdAt),
  ],
);

/**
 * Lampiran deal (proposal, PO, dll.). Isi file disimpan di R2 (`ATTACHMENTS`,
 * privat) dengan key buatan server; nama asli hanya untuk tampilan dan unduhan.
 */
export const projectAttachments = sqliteTable(
  "project_attachments",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    uploaderPersonnelId: text("uploader_personnel_id")
      .notNull()
      .references(() => personnel.id),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    createdAt: integer("created_at").notNull(),
    deletedAt: integer("deleted_at"),
  },
  (table) => [
    index("project_attachments_project_idx").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);
