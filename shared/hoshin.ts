// Perhitungan Hoshin Plan: target dan realisasi per bulan, FY principal, dan
// konversi kurs. Fungsi murni, dipakai halaman Hoshin Plan dan export.
import { findByBrand } from "./brands";
import type { DealCurrency } from "./schemas/project";
import type { MonthlyWonItem, TargetView } from "./types";

export const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

/** Bagi rata tanpa kehilangan sisa pembulatan: jumlahnya selalu sama dengan `total`. */
export function splitEvenly(total: number, parts = 12): number[] {
  const upTo = (k: number) => Math.floor((total * k) / parts);
  return Array.from({ length: parts }, (_, i) =>
    i === parts - 1 ? total - upTo(i) : upTo(i + 1) - upTo(i),
  );
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Nomor urut bulan dari `YYYY-MM...`, supaya selisih bulan bisa dihitung. */
function monthIndex(value: string): number {
  return Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
}

function monthText(index: number): string {
  const month = String((index % 12) + 1).padStart(2, "0");
  return `${Math.floor(index / 12)}-${month}`;
}

/** Awal, akhir, dan sisa bulan penuh FY principal setelah bulan ini (0 sampai 12). */
export function fiscalYear(start: string, today: string) {
  const first = monthIndex(start);
  const last = first + 11;
  return {
    start,
    end: monthText(last),
    remaining: Math.min(12, Math.max(0, last - monthIndex(today))),
  };
}

export function convert(
  amount: number,
  from: DealCurrency,
  to: DealCurrency,
  rate: number | null,
): number {
  if (from === to || rate === null) return amount;
  return to === "IDR" ? amount * rate : amount / rate;
}

/** `report` = angka PO dari laporan DQ, `won` = Close Won di RADAR. */
export type ActualSource = "report" | "won";

export type HoshinRow = {
  item: TargetView;
  /** Kurs yang dipakai baris ini, `null` bila tahun ini belum punya kurs. */
  rate: number | null;
  fiscal: ReturnType<typeof fiscalYear>;
  target: number;
  targetMonths: number[];
  actualMonths: number[];
  actualTotal: number;
  /** YTD versi principal; dari laporan DQ selama FY bila belum diisi. */
  principalYtd: number;
  principalEstimated: boolean;
  /** Pencapaian terhadap target, `null` bila target 0. */
  ratio: number | null;
  gap: number;
  previousActual: number | null;
};

export type HoshinInput = {
  year: number;
  /** Target per tahun; tahun tetangga dipakai untuk FY yang melewati Desember. */
  itemsByYear: ReadonlyMap<number, readonly TargetView[]>;
  won: readonly MonthlyWonItem[];
  source: ActualSource;
  currency: DealCurrency;
  /** Kurs tahunan. Brand dengan `usd_idr_rate` memakai kursnya sendiri. */
  rate: number | null;
  today: string;
};

type Branded = Pick<TargetView, "product_name" | "aliases">;

/** Cari brand yang sama memakai nama utama, lalu setiap nama lainnya. */
function findByAnyName<T extends Branded>(
  items: readonly T[],
  { product_name, aliases }: Branded,
): T | undefined {
  for (const name of [product_name, ...aliases]) {
    const found = findByBrand(items, name);
    if (found) return found;
  }
  return undefined;
}

/**
 * Baris Hoshin Plan dalam satu mata uang tampilan. Tanpa kurs, IDR dan USD tidak
 * dijumlahkan: hanya target dengan mata uang tampilan yang keluar.
 */
export function hoshinRows(input: HoshinInput): HoshinRow[] {
  const { year, itemsByYear, currency } = input;
  const all = itemsByYear.get(year) ?? [];
  const items = all.filter(
    (item) => input.rate !== null || item.currency === currency,
  );
  const won = input.won.map((w) => ({
    ...w,
    product_name: w.name,
    aliases: [],
  }));
  return items.map((item) => {
    const rate = input.rate === null ? null : (item.usd_idr_rate ?? input.rate);
    const to = (amount: number) =>
      convert(amount, item.currency, currency, rate);
    const sibling = (other: number): TargetView | undefined => {
      if (other === year) return item;
      const candidates = (itemsByYear.get(other) ?? []).filter(
        (x) => x.currency === item.currency,
      );
      return findByAnyName(candidates, item);
    };
    const fiscal = fiscalYear(item.fy_start ?? `${year}-01`, input.today);
    const first = monthIndex(fiscal.start);
    const inFiscalYear = sum(
      Array.from({ length: 12 }, (_, i) => {
        const index = first + i;
        const actuals = sibling(Math.floor(index / 12))?.actuals;
        return actuals?.[index % 12] ?? 0;
      }),
    );
    const target = to(item.total);
    const principalYtd = to(item.principal_ytd ?? inFiscalYear);
    // Brand dengan target IDR dan USD punya dua baris: tiap baris menghitung
    // deal bermata uang sama saja, supaya satu deal tidak masuk dua kali.
    const twin = all.find(
      (other) =>
        other.currency !== item.currency &&
        findByAnyName([item], other) !== undefined,
    );
    const wonItem =
      findByAnyName(won, item) ?? (twin && findByAnyName(won, twin));
    const wonMonth = (month: number) => {
      const idr = wonItem?.idr[month] ?? 0;
      const usd = wonItem?.usd[month] ?? 0;
      const own = to(item.currency === "IDR" ? idr : usd);
      if (twin) return own;
      if (rate === null) return currency === "IDR" ? idr : usd;
      return (
        convert(idr, "IDR", currency, rate) +
        convert(usd, "USD", currency, rate)
      );
    };
    const actualMonths =
      input.source === "report"
        ? item.actuals.map(to)
        : MONTH_LABELS.map((_, month) => wonMonth(month));
    const previous =
      item.previous_actual ?? sum(sibling(year - 1)?.actuals ?? []);
    return {
      item,
      rate,
      fiscal,
      target,
      targetMonths: item.months.map(to),
      actualMonths,
      actualTotal: sum(actualMonths),
      principalYtd,
      principalEstimated: item.principal_ytd === null,
      ratio: target > 0 ? principalYtd / target : null,
      gap: target - principalYtd,
      previousActual: previous > 0 ? to(previous) : null,
    };
  });
}

export type HoshinTotals = Pick<
  HoshinRow,
  | "target"
  | "targetMonths"
  | "actualMonths"
  | "actualTotal"
  | "principalYtd"
  | "ratio"
  | "gap"
> & { previousActual: number };

export function hoshinTotals(rows: readonly HoshinRow[]): HoshinTotals {
  const total = (pick: (row: HoshinRow) => number) => sum(rows.map(pick));
  const months = (key: "targetMonths" | "actualMonths") =>
    MONTH_LABELS.map((_, i) => total((row) => row[key][i] ?? 0));
  const target = total((row) => row.target);
  const principalYtd = total((row) => row.principalYtd);
  return {
    target,
    targetMonths: months("targetMonths"),
    actualMonths: months("actualMonths"),
    actualTotal: total((row) => row.actualTotal),
    principalYtd,
    ratio: target > 0 ? principalYtd / target : null,
    gap: target - principalYtd,
    previousActual: total((row) => row.previousActual ?? 0),
  };
}

/** Jumlah bulan target yang sudah selesai pada `today` (0 sampai 12). */
export function monthsDone(year: number, today: string): number {
  return Math.min(12, Math.max(0, monthIndex(today) - year * 12));
}
