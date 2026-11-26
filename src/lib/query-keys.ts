/**
 * Query key terpusat untuk TanStack Query. Ditambah per resource di task berikutnya.
 */
export const queryKeys = {
  health: ["health"] as const,
  me: ["me"] as const,
  personnel: {
    all: ["personnel"] as const,
    list: (includeInactive: boolean) =>
      ["personnel", "list", { includeInactive }] as const,
  },
  products: {
    all: ["products"] as const,
    list: (activeOnly: boolean) =>
      ["products", "list", { activeOnly }] as const,
  },
  divisions: {
    all: ["divisions"] as const,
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
  google: {
    status: ["google", "status"] as const,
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
    all: ["reports"] as const,
    summary: (month: string, tps: string | null) =>
      ["reports", "summary", { month, tps }] as const,
  },
  certifications: {
    all: ["certifications"] as const,
    list: (filters: Record<string, unknown>) =>
      ["certifications", "list", filters] as const,
    issuers: ["certifications", "issuers"] as const,
  },
  activityTypes: {
    all: ["activity-types"] as const,
    /** Semua tipe untuk filter halaman Aktivitas. */
    list: ["activity-types", "list"] as const,
    /** Opsi combobox (`EntityOption`), bentuk data beda dari `list`. */
    options: (q: string) => ["activity-types", "options", q] as const,
  },
  activities: {
    all: ["activities"] as const,
    list: (filters: Record<string, unknown>) =>
      ["activities", "list", filters] as const,
  },
  projects: {
    all: ["projects"] as const,
    list: (filters: Record<string, unknown>) =>
      ["projects", "list", filters] as const,
    detail: (id: string) => ["projects", "detail", id] as const,
  },
};
