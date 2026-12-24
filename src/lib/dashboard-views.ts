// Aturan dashboard per divisi: tampilan mana yang berlaku, periode kuartal, dan
// teks perbandingan. Murni (tanpa React) supaya bisa dites.
import type { DealCurrency } from "../../shared/schemas/project";
import {
  holdsDeals,
  TENANT_DIVISION_LABELS,
  type TeamDivision,
  type TenantDivision,
} from "../../shared/tenant";
import type { InsightsResponse, MoneyPair } from "../../shared/types";
import type { DashboardRole } from "./dashboard-insights";

/** `all` = gabungan PS dan TPS, hanya untuk tampilan eksekutif. */
export type DashboardDivision = TeamDivision | "all";

export const DASHBOARD_DIVISION_LABELS: Record<DashboardDivision, string> = {
  all: "Gabungan",
  ...TENANT_DIVISION_LABELS,
};

/**
 * Divisi dari tim yang dipilih. Marketing selalu ikut bagi yang punya akses:
 * pemilih tim menyaring deal, sedangkan Marketing tidak punya deal.
 */
export function dashboardDivisions(
  access: readonly { id: string; division: TeamDivision }[],
  selected: readonly string[],
): TeamDivision[] {
  return access
    .filter(
      ({ id, division }) => !holdsDeals(division) || selected.includes(id),
    )
    .map(({ division }) => division);
}

/** Tampilan yang bisa dipilih untuk tim yang sedang dipilih, yang bawaan dulu. */
export function divisionOptions(
  role: DashboardRole,
  selected: readonly TeamDivision[],
): DashboardDivision[] {
  const deals = (["ps", "tps"] as const).filter((division) =>
    selected.includes(division),
  );
  const marketing = selected.includes("marketing");
  // Gabungan berisi PS dan TPS, jadi tidak ada gunanya bila hanya Marketing.
  const all = role === "executive" && (deals.length > 0 || !marketing);
  return [
    ...(all ? (["all"] as const) : []),
    ...deals,
    ...(marketing ? (["marketing"] as const) : []),
  ];
}

/** Divisi mengikuti tim yang dipilih; pilihan pengguna berlaku bila tersedia. */
export function resolveDivision(
  role: DashboardRole,
  selected: readonly TeamDivision[],
  requested: DashboardDivision | undefined,
): DashboardDivision {
  const options = divisionOptions(role, selected);
  if (requested && options.includes(requested)) return requested;
  return options[0] ?? "tps";
}

export type Quarter = { year: number; quarter: number };

export function shiftQuarter({ year, quarter }: Quarter, delta: number) {
  const index = year * 4 + quarter - 1 + delta;
  return { year: Math.floor(index / 4), quarter: (index % 4) + 1 };
}

/** Nilai kuartal di URL, sama dengan filter Funnel (`2027-Q1`). */
export function quarterKey({ year, quarter }: Quarter): string {
  return `${year}-Q${quarter}`;
}

export function parseQuarter(key: string | undefined, today: string): Quarter {
  const match = /^(\d{4})-Q([1-4])$/.exec(key ?? "");
  if (match) return { year: Number(match[1]), quarter: Number(match[2]) };
  const month = Number(today.slice(5, 7));
  return { year: Number(today.slice(0, 4)), quarter: Math.ceil(month / 3) };
}

/** Kuartal yang belum mulai tidak punya angka yang bisa dibandingkan. */
export function isFutureQuarter(scope: Quarter, today: string): boolean {
  return quarterKey(scope) > quarterKey(parseQuarter(undefined, today));
}

export function quarterLabel({ year, quarter }: Quarter): string {
  return `Q${quarter} ${year}`;
}

export type Comparison = {
  direction: "up" | "down" | "same";
  /** Naik dianggap baik kecuali `better` = "down". */
  tone: "good" | "bad" | "neutral";
  text: string;
};

/** Bandingkan dengan kuartal sebelumnya. `null` bila salah satunya tidak ada. */
export function compare(
  current: number | null,
  previous: number | null,
  format: (value: number) => string,
  better: "up" | "down" = "up",
): Comparison | null {
  if (current === null || previous === null) return null;
  const difference = current - previous;
  if (difference === 0) {
    return {
      direction: "same",
      tone: "neutral",
      text: "Sama dengan kuartal lalu",
    };
  }
  const direction = difference > 0 ? "up" : "down";
  return {
    direction,
    tone: direction === better ? "good" : "bad",
    text: `${direction === "up" ? "Naik" : "Turun"} ${format(Math.abs(difference))} dari kuartal lalu`,
  };
}

/** Bagian terhadap total, `null` bila total 0. */
export function ratio(part: number, total: number): number | null {
  return total > 0 ? part / total : null;
}

export function percentText(value: number | null): string {
  return value === null ? "–" : `${Math.round(value * 100)}%`;
}

export type DashboardScope = Quarter & {
  /** Diisi bila tampilan dipersempit ke satu divisi dari tim yang dipilih. */
  division?: TenantDivision;
  /** Angka satu orang (dashboard Staff). */
  owner?: string;
};

/** Search Funnel yang menampilkan deal di balik sebuah angka dashboard. */
export function dealSearch(
  { division, owner }: DashboardScope,
  search: Record<string, string>,
): Record<string, string> {
  return {
    ...(division ? { team: division } : {}),
    ...(owner ? { tps: owner } : {}),
    ...search,
  };
}

export type BrandProgress = {
  name: string;
  target: number;
  won: number;
  forecast: number;
  /** Sisa ke target setelah forecast, 0 bila terlampaui. */
  gap: number;
};

function toProgress(
  products: InsightsResponse["products"],
  currency: DealCurrency,
): BrandProgress[] {
  const pick = (pair: MoneyPair) => (currency === "IDR" ? pair.idr : pair.usd);
  return products.map((product) => {
    const target = pick(product.target);
    const won = pick(product.won);
    const forecast = pick(product.forecast);
    return {
      name: product.name,
      target,
      won,
      forecast,
      gap: Math.max(0, target - won - forecast),
    };
  });
}

/** Brand dengan target di kuartal ini, target terbesar dulu. */
export function brandProgress(
  products: InsightsResponse["products"],
  currency: DealCurrency,
): BrandProgress[] {
  return toProgress(products, currency)
    .filter((brand) => brand.target > 0)
    .sort((a, b) => b.target - a.target);
}

/** Brand yang punya Close Won atau forecast, untuk tahun tanpa target. */
export function brandResults(
  products: InsightsResponse["products"],
  currency: DealCurrency,
): BrandProgress[] {
  const total = (brand: BrandProgress) => brand.won + brand.forecast;
  return toProgress(products, currency)
    .filter((brand) => total(brand) > 0)
    .sort((a, b) => total(b) - total(a));
}
