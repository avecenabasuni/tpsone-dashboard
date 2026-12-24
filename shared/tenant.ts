// Konstanta Tenant (tim) bersama browser dan Worker. Agnostik runtime.

/** Tenant hasil migrasi 0018 yang menampung semua data sebelum multi-tenant. */
export const FIRST_TENANT_ID = "tnt_tps1";

/** Nama awal Tenant_Pertama. */
export const FIRST_TENANT_NAME = "TPS 1";

/**
 * Divisi yang memegang deal: TPS (Technical Product Specialist, sisi teknis
 * produk) dan PS (Product Specialist, lisensi dan finansial). Funnel, import
 * deal, dan perbandingan tim hanya memakai dua divisi ini.
 */
export const TENANT_DIVISIONS = ["tps", "ps"] as const;
export type TenantDivision = (typeof TENANT_DIVISIONS)[number];

/** Semua divisi tim. Marketing punya Hoshin Plan sendiri dan tidak memegang deal. */
export const TEAM_DIVISIONS = [...TENANT_DIVISIONS, "marketing"] as const;
export type TeamDivision = (typeof TEAM_DIVISIONS)[number];

export const TENANT_DIVISION_LABELS: Record<TeamDivision, string> = {
  tps: "TPS",
  ps: "PS",
  marketing: "Marketing",
};

export function holdsDeals(division: TeamDivision): division is TenantDivision {
  return division !== "marketing";
}

/** Salah bila semua tim yang bisa diakses adalah tim Marketing. */
export function worksWithDeals(
  access: readonly { division: TeamDivision }[],
): boolean {
  return (
    access.length === 0 || access.some((team) => holdsDeals(team.division))
  );
}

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
