// Konstanta Tenant (tim) bersama browser dan Worker. Agnostik runtime.

/** Tenant hasil migrasi 0018 yang menampung semua data sebelum multi-tenant. */
export const FIRST_TENANT_ID = "tnt_tps1";

/** Nama awal Tenant_Pertama. */
export const FIRST_TENANT_NAME = "TPS 1";

/**
 * Divisi sebuah Tenant: TPS (Technical Product Specialist, sisi teknis
 * produk) atau PS (Product Specialist, lisensi dan finansial).
 * Dipakai untuk mengelompokkan tim di pemilih tim dan Management View.
 */
export const TENANT_DIVISIONS = ["tps", "ps"] as const;
export type TenantDivision = (typeof TENANT_DIVISIONS)[number];

export const TENANT_DIVISION_LABELS: Record<TenantDivision, string> = {
  tps: "TPS",
  ps: "PS",
};

/** Batas panjang nama Tenant (karakter). */
export const TENANT_NAME_MIN = 1;
export const TENANT_NAME_MAX = 60;

/** Nama header Pilihan_Tenant yang dikirim client. */
export const TENANT_HEADER = "X-Tenant-Ids";

/** Batas isi header `X-Tenant-Ids`. */
export const TENANT_HEADER_MIN_IDS = 1;
export const TENANT_HEADER_MAX_IDS = 100;
export const TENANT_ID_MAX_LENGTH = 64;

/**
 * Peringatan di dialog hapus permanen Tenant. Disimpan di satu tempat supaya
 * mudah diganti saat paket atau platform berubah.
 */
export const TENANT_DELETE_RETENTION_NOTE =
  "Pemulihan hanya lewat D1 Time Travel: 7 hari di paket Free, 30 hari di Workers Paid.";
