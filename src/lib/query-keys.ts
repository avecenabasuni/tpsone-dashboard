/**
 * Query key terpusat untuk TanStack Query. Ditambah per resource di task berikutnya.
 */
import { selectionKey } from "./tenant-selection";

/**
 * Key Data_Per_Tenant diawali `selectionKey()` (Pilihan_Tenant saat ini),
 * supaya cache satu pilihan tidak terbaca pilihan lain. Properti `all` dan
 * key tetap berupa getter agar nilai pilihan dibaca saat dipakai.
 */
export const queryKeys = {
  health: ["health"] as const,
  system: ["system-status"] as const,
  integrationAudit: (service: string, page: number) =>
    ["integration-audit", service, page] as const,
  /** Global (bukan Data_Per_Tenant): provider AI di menu API. */
  aiProviders: ["ai-providers"] as const,
  me: ["me"] as const,
  /** Profil sendiri (Settings > Profil), tidak tergantung Pilihan_Tenant. */
  ownProfile: ["me", "profile"] as const,
  personnel: {
    get all() {
      return [selectionKey(), "personnel"] as const;
    },
    list: (includeInactive: boolean, tenantId?: string) =>
      [
        selectionKey(),
        "personnel",
        "list",
        { includeInactive, tenantId },
      ] as const,
  },
  products: {
    get all() {
      return [selectionKey(), "products"] as const;
    },
    list: (activeOnly: boolean, tenantId?: string) =>
      [selectionKey(), "products", "list", { activeOnly, tenantId }] as const,
  },
  divisions: {
    all: ["divisions"] as const,
  },
  // Pengelolaan Tenant (Admin_Global) bukan Data_Per_Tenant terpilih, jadi
  // tanpa `selectionKey()`: isinya sama untuk semua Pilihan_Tenant.
  tenants: {
    all: ["tenants"] as const,
    list: ["tenants", "list"] as const,
    reactivationPreview: (id: string) =>
      ["tenants", "reactivation-preview", id] as const,
    deletePreview: (id: string) => ["tenants", "delete-preview", id] as const,
    members: (id: string) => ["tenants", "members", id] as const,
    /** Produk aktif satu Tenant untuk form keanggotaan dan tambah personnel. */
    products: (id: string) => ["tenants", "products", id] as const,
    /** Semua personnel aktif (`?scope=all`) untuk combobox tambah anggota. */
    personnelOptions: ["tenants", "personnel-options"] as const,
  },
  suggestions: {
    all: ["suggestions"] as const,
    implemented: ["suggestions", "implemented"] as const,
    list: (status: string | undefined) =>
      ["suggestions", "list", { status }] as const,
  },
  // `search` berisi baris Settings > Master Data, `options` berisi opsi
  // combobox (`EntityOption`). Bentuk datanya beda, jadi key-nya wajib beda.
  customers: {
    all: ["customers"] as const,
    search: (q: string) => ["customers", "search", q] as const,
    options: (q: string) => ["customers", "options", q] as const,
  },
  salesPeople: {
    all: ["sales-people"] as const,
    search: (q: string) => ["sales-people", "search", q] as const,
    options: (q: string, divisionId: string | undefined) =>
      ["sales-people", "options", q, divisionId ?? ""] as const,
  },
  settings: {
    all: ["settings"] as const,
  },
  // Notifikasi mencakup semua tim yang boleh dibuka, jadi tanpa `selectionKey()`.
  notifications: {
    all: ["notifications"] as const,
    count: ["notifications", "count"] as const,
    lists: ["notifications", "list"] as const,
    list: (tab: string, sort: string, priority?: string) =>
      ["notifications", "list", tab, sort, priority] as const,
    preferences: ["notifications", "preferences"] as const,
  },
  automation: ["automation"] as const,
  smtp: ["smtp"] as const,
  google: {
    status: ["google", "status"] as const,
    autoScan: ["google", "auto-scan"] as const,
  },
  intelligence: {
    get all() {
      return [selectionKey(), "intelligence"] as const;
    },
    list: (projectId?: string) =>
      [selectionKey(), "intelligence", "list", projectId] as const,
    get whatsapp() {
      return [selectionKey(), "intelligence", "whatsapp"] as const;
    },
  },
  chat: {
    threads: ["chat", "threads"] as const,
    thread: (id: string) => ["chat", "thread", id] as const,
  },
  ai: {
    models: ["ai", "models"] as const,
    usage: (month: string) => ["ai", "usage", month] as const,
  },
  reports: {
    get all() {
      return [selectionKey(), "reports"] as const;
    },
    summary: (month: string, tps: string | null, teams?: string) =>
      [selectionKey(), "reports", "summary", { month, tps, teams }] as const,
    insights: (query: Record<string, string>) =>
      [selectionKey(), "reports", "insights", query] as const,
    commercial: (query: Record<string, string>) =>
      [selectionKey(), "reports", "commercial", query] as const,
    technical: (query: Record<string, string>) =>
      [selectionKey(), "reports", "technical", query] as const,
    monthlyWon: (year: number) =>
      [selectionKey(), "reports", "monthly-won", year] as const,
  },
  /** Target produk berlaku untuk seluruh perusahaan, tidak tergantung tim. */
  targets: (year: number) => ["targets", year] as const,
  /** Hoshin Plan Marketing; server hanya mengirim tim yang boleh dibuka. */
  kpis: {
    all: ["kpis"] as const,
    year: (year: number) => ["kpis", year] as const,
  },
  certifications: {
    get all() {
      return [selectionKey(), "certifications"] as const;
    },
    list: (filters: Record<string, unknown>) =>
      [selectionKey(), "certifications", "list", filters] as const,
    get issuers() {
      return [selectionKey(), "certifications", "issuers"] as const;
    },
  },
  activityTypes: {
    all: ["activity-types"] as const,
    /** Semua tipe untuk filter halaman Aktivitas. */
    list: ["activity-types", "list"] as const,
    /** Opsi combobox (`EntityOption`), bentuk data beda dari `list`. */
    options: (q: string) => ["activity-types", "options", q] as const,
  },
  activities: {
    get all() {
      return [selectionKey(), "activities"] as const;
    },
    list: (filters: Record<string, unknown>) =>
      [selectionKey(), "activities", "list", filters] as const,
  },
  renewals: {
    get all() {
      return [selectionKey(), "projects", "renewals"] as const;
    },
  },
  projects: {
    get all() {
      return [selectionKey(), "projects"] as const;
    },
    list: (filters: Record<string, unknown>) =>
      [selectionKey(), "projects", "list", filters] as const,
    get participants() {
      return [selectionKey(), "projects", "participants"] as const;
    },
    summary: (filters: Record<string, unknown>) =>
      [selectionKey(), "projects", "summary", filters] as const,
    detail: (id: string) => [selectionKey(), "projects", "detail", id] as const,
    suggestions: (id: string) =>
      [selectionKey(), "projects", "suggestions", id] as const,
    /** Di bawah `all`: deal yang berubah membuat sarannya usang. */
    get allNextSteps() {
      return [selectionKey(), "projects", "next-steps"] as const;
    },
    nextSteps: (source: Record<string, string>) =>
      [selectionKey(), "projects", "next-steps", source] as const,
    linkCandidates: (params: Record<string, string>) =>
      [selectionKey(), "projects", "link-candidates", params] as const,
  },
};
