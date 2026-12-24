// Perhitungan Hoshin Plan Marketing: status, susunan induk dan turunan, serta
// angka per kuartal. Fungsi murni, dipakai halaman Hoshin Plan dan dashboard.
import { MONTH_LABELS, monthsDone, sum } from "./hoshin";
import type { KpiResult, KpiView } from "./types";

/**
 * `achieved` target setahun tercapai, `behind` di bawah target bulan yang sudah
 * lewat, `on_track` memenuhi target sampai bulan lalu, `upcoming` belum ada
 * target yang jatuh tempo.
 */
export type KpiStatus = "achieved" | "on_track" | "behind" | "upcoming";

export const KPI_STATUSES = [
  "behind",
  "on_track",
  "achieved",
  "upcoming",
] as const satisfies readonly KpiStatus[];

export const KPI_STATUS_LABELS: Record<KpiStatus, string> = {
  achieved: "Tercapai",
  on_track: "Sesuai jadwal",
  behind: "Tertinggal",
  upcoming: "Belum jatuh tempo",
};

/** Selisih pembulatan dua desimal, supaya 0,1 + 0,2 tetap memenuhi 0,3. */
const EPSILON = 0.005;
const reaches = (actual: number, target: number) => actual >= target - EPSILON;

export type KpiRow = {
  item: KpiView;
  /** Hasil per bulan, `null` bila belum dilaporkan. */
  results: (KpiResult | null)[];
  target: number;
  actual: number;
  /** Target kumulatif dari bulan yang sudah lewat. */
  due: number;
  /** Capaian terhadap target setahun, `null` bila target 0. */
  ratio: number | null;
  status: KpiStatus;
};

export function kpiRow(item: KpiView, today: string): KpiRow {
  const results = MONTH_LABELS.map(
    (_, index) =>
      item.results.find((result) => result.month === index + 1) ?? null,
  );
  const target = sum(item.months);
  const actual = sum(item.results.map((result) => result.value));
  const due = sum(item.months.slice(0, monthsDone(item.year, today)));
  const status: KpiStatus =
    target > 0 && reaches(actual, target)
      ? "achieved"
      : !reaches(actual, due)
        ? "behind"
        : due > 0 || actual > 0
          ? "on_track"
          : "upcoming";
  return {
    item,
    results,
    target,
    actual,
    due,
    ratio: target > 0 ? actual / target : null,
    status,
  };
}

export type KpiNode = KpiRow & {
  children: KpiNode[];
  /** Hal yang perlu dicek pemilik rencana; angkanya tidak diubah aplikasi. */
  notes: string[];
};

/** Target per kuartal, untuk membandingkan induk dan turunan. */
function quarters(months: readonly number[]): number[] {
  return [0, 3, 6, 9].map((start) => sum(months.slice(start, start + 3)));
}

function equal(a: readonly number[], b: readonly number[]): boolean {
  return a.every((value, index) => Math.abs(value - (b[index] ?? 0)) < EPSILON);
}

const MONEY_UNIT = /\b(idr|rp|rupiah|usd|milyar|miliar)\b/i;
/** Satuan ya atau tidak ("Tercapai / Belum") tidak sebanding dengan jumlah. */
const YES_NO_UNIT = /tercapai|belum/i;

const plain = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
export const formatKpi = (value: number) => plain.format(value);

/**
 * Target turunan dianggap cocok bila jumlahnya sama dengan induk, atau bila
 * setiap turunan membawa target induk (satu post ditulis dan didesain dua orang).
 */
function targetNote(
  item: KpiView,
  children: readonly KpiView[],
): string | null {
  const comparable = children.filter((child) => !YES_NO_UNIT.test(child.unit));
  if (YES_NO_UNIT.test(item.unit) || comparable.length === 0) return null;
  const own = quarters(item.months);
  const each = comparable.map((child) => quarters(child.months));
  const total = own.map((_, index) => sum(each.map((q) => q[index] ?? 0)));
  if (equal(own, total) || each.every((q) => equal(own, q))) return null;
  const text = (values: readonly number[]) => values.map(formatKpi).join(" / ");
  return `Target per kuartal ${text(own)}, sedangkan jumlah turunannya ${text(total)}.`;
}

/** Susun KPI menjadi induk dan turunan. Induk yang tidak ada di rencana diabaikan. */
export function kpiTree(items: readonly KpiView[], today: string): KpiNode[] {
  const byParent = new Map<string, KpiView[]>();
  const roots: KpiView[] = [];
  const key = (item: KpiView, code: string) =>
    `${item.tenant_id}/${item.year}/${code}`;
  const byCode = new Map(items.map((item) => [key(item, item.code), item]));
  for (const item of items) {
    const parent = item.parent_code ? key(item, item.parent_code) : null;
    if (parent === null || !byCode.has(parent) || isLoop(item)) {
      roots.push(item);
      continue;
    }
    byParent.set(parent, [...(byParent.get(parent) ?? []), item]);
  }

  /** Induk yang menunjuk balik ke KPI ini sendiri; tanpa ini barisnya hilang. */
  function isLoop(item: KpiView): boolean {
    const seen = new Set([item.code]);
    let code = item.parent_code;
    while (code) {
      if (seen.has(code)) return code === item.code;
      seen.add(code);
      code = byCode.get(key(item, code))?.parent_code ?? null;
    }
    return false;
  }

  function build(item: KpiView, parent: KpiView | null): KpiNode {
    const children = byParent.get(key(item, item.code)) ?? [];
    const notes = [
      targetNote(item, children),
      parent && MONEY_UNIT.test(item.unit) && !MONEY_UNIT.test(parent.unit)
        ? `Satuannya "${item.unit}", sedangkan KPI induknya "${parent.unit}".`
        : null,
    ].filter((note) => note !== null);
    return {
      ...kpiRow(item, today),
      children: children.map((child) => build(child, item)),
      notes,
    };
  }
  return roots.map((item) => build(item, null));
}

/** Semua KPI di pohon, induk sebelum turunannya. */
export function flattenKpis(nodes: readonly KpiNode[]): KpiNode[] {
  return nodes.flatMap((node) => [node, ...flattenKpis(node.children)]);
}

export function countStatuses(
  rows: readonly KpiRow[],
): Record<KpiStatus, number> {
  const counts = { achieved: 0, on_track: 0, behind: 0, upcoming: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

export type KpiQuarter = {
  row: KpiRow;
  target: number;
  actual: number;
  reached: boolean;
};

/** KPI yang punya target di kuartal ini, yang belum tercapai lebih dulu. */
export function quarterKpis(
  rows: readonly KpiRow[],
  quarter: number,
): KpiQuarter[] {
  const start = (quarter - 1) * 3;
  return rows
    .map((row) => {
      const target = sum(row.item.months.slice(start, start + 3));
      const actual = sum(
        row.results.slice(start, start + 3).map((result) => result?.value ?? 0),
      );
      return { row, target, actual, reached: reaches(actual, target) };
    })
    .filter((entry) => entry.target > 0)
    .sort((a, b) => Number(a.reached) - Number(b.reached));
}

export type KpiPerson = {
  /** Akun bila sudah terhubung, selain itu nama di file. */
  key: string;
  name: string;
  linked: boolean;
  rows: KpiRow[];
  counts: Record<KpiStatus, number>;
  /** Rata-rata capaian terhadap target setahun, tiap KPI maksimal 100%. */
  progress: number;
};

export function picKey({ pic }: KpiView): string {
  return pic.id ?? `name:${pic.name}`;
}

export function picName({ pic }: KpiView): string {
  return pic.full_name ?? pic.name;
}

/** Progres per PIC, KPI terbanyak dulu. */
export function kpiPeople(rows: readonly KpiRow[]): KpiPerson[] {
  const groups = new Map<string, KpiRow[]>();
  for (const row of rows) {
    const key = picKey(row.item);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups]
    .map(([key, own]) => ({
      key,
      name: own[0] ? picName(own[0].item) : key,
      linked: own[0]?.item.pic.id != null,
      rows: own,
      counts: countStatuses(own),
      progress: averageProgress(own),
    }))
    .sort(
      (a, b) =>
        b.rows.length - a.rows.length || a.name.localeCompare(b.name, "id"),
    );
}

export function averageProgress(rows: readonly KpiRow[]): number {
  const rated = rows.flatMap((row) =>
    row.ratio === null ? [] : [Math.min(1, row.ratio)],
  );
  return rated.length > 0 ? sum(rated) / rated.length : 0;
}

/** "712,5", "1.250", atau "1250" menjadi angka; `null` bila bukan angka 0 ke atas. */
export function parseKpiNumber(text: string): number | null {
  const value = text.trim();
  const grouped = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(value);
  if (!grouped && !/^\d+([.,]\d{1,2})?$/.test(value)) return null;
  return Number(
    (grouped ? value.replaceAll(".", "") : value).replace(",", "."),
  );
}

/** Bulan (1-12) yang paling mungkin mau diisi: yang terlewat, lalu bulan berjalan. */
export function monthToReport({ item, results }: KpiRow, today: string) {
  const current = Math.min(12, monthsDone(item.year, today) + 1);
  const late = results.findIndex(
    (result, index) =>
      index + 1 < current && result === null && (item.months[index] ?? 0) > 0,
  );
  return late === -1 ? current : late + 1;
}

/** Bulan yang sudah lewat, punya target, tapi belum dilaporkan. */
export function unreportedMonths(
  { item, results }: KpiRow,
  today: string,
): number[] {
  return results.flatMap((result, index) =>
    index < monthsDone(item.year, today) &&
    result === null &&
    (item.months[index] ?? 0) > 0
      ? [index + 1]
      : [],
  );
}
