// Pencocokan nama brand. File quota, file Hoshin, dan katalog RADAR menulis
// brand yang sama dengan cara berbeda ("DELL-ISG", "DELL ESG"). Target
// menyimpan nama lain di `aliases`; daftar di sini hanya nilai awalnya.

/** Sama dengan fungsi SQL `radar_brand_key` (backend/migrations/0009). */
export function brandKey(name: string): string {
  const key = name.toLowerCase().replace(/[\s_./()&-]+/g, "");
  return key === "" ? name.trim().toLowerCase() : key;
}

type Brand = {
  names: readonly string[];
  /** Bulan awal tahun fiskal principal (1 = Januari). */
  fiscalMonth?: number;
};

const BRANDS: readonly Brand[] = [
  { names: ["HPE"], fiscalMonth: 11 },
  { names: ["HPINC", "HPI", "HP Inc"], fiscalMonth: 11 },
  {
    names: ["HPEN", "HPE Aruba & Juniper", "HPE Aruba", "Aruba"],
    fiscalMonth: 11,
  },
  { names: ["DELL-ISG", "DELL ESG"], fiscalMonth: 2 },
  { names: ["DELL-CSG"], fiscalMonth: 2 },
  { names: ["HITACHI", "Hitachi Vantara"], fiscalMonth: 4 },
  { names: ["CISCO"], fiscalMonth: 8 },
  { names: ["VMWARE", "VMware by Broadcom"], fiscalMonth: 11 },
  { names: ["COHESITY", "Veritas"], fiscalMonth: 8 },
  { names: ["UIPATH"], fiscalMonth: 2 },
  { names: ["NUTANIX"], fiscalMonth: 8 },
  { names: ["NEWRELIC"], fiscalMonth: 4 },
  { names: ["NETAPP"], fiscalMonth: 5 },
  { names: ["AWS (ARR)", "AWS"] },
  { names: ["PALOALTO", "Palo Alto Networks"] },
  { names: ["IDIRA", "CyberArk"] },
  { names: ["Omnissa", "Ominssa"] },
];

function findBrand(name: string): Brand | undefined {
  const key = brandKey(name);
  return BRANDS.find((brand) => brand.names.some((n) => brandKey(n) === key));
}

/** Nama lain yang dikenal untuk brand ini, tanpa nama yang dipakai sendiri. */
export function knownAliases(name: string): string[] {
  const key = brandKey(name);
  return (findBrand(name)?.names ?? []).filter((n) => brandKey(n) !== key);
}

/**
 * Awal FY principal (`YYYY-MM`) untuk target satu tahun: FY yang sebagian besar
 * bulannya jatuh di tahun itu (mulai November -> tahun sebelumnya).
 */
export function defaultFiscalStart(name: string, year: number): string {
  const month = findBrand(name)?.fiscalMonth ?? 1;
  const start = month <= 7 ? year : year - 1;
  return `${start}-${String(month).padStart(2, "0")}`;
}

type Named = { product_name: string; aliases: string[] };

/** Target untuk nama brand ini: nama sendiri dulu, lalu nama lain. */
export function findByBrand<T extends Named>(
  items: readonly T[],
  name: string,
): T | undefined {
  const key = brandKey(name);
  return (
    items.find((item) => brandKey(item.product_name) === key) ??
    items.find((item) => item.aliases.some((alias) => brandKey(alias) === key))
  );
}
