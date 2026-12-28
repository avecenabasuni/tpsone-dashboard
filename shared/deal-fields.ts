// Kolom deal ala sheet PS: jenis deal, target close, distributor, deal reg.
// Dipakai TPS dan PS. Fungsi di sini murni supaya bisa dites tanpa DB.

export const DEAL_TYPES = ["new", "renewal"] as const;
export type DealType = (typeof DEAL_TYPES)[number];
export const DEAL_TYPE_LABELS: Record<DealType, string> = {
  new: "New",
  renewal: "Renewal",
};

export const DISTRIBUTOR_MAX = 100;
export const DEAL_REG_MAX = 60;

/** Bulan target close disimpan sebagai `YYYY-MM`. */
export const TARGET_CLOSE_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

const MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

/** Kuartal kalender (FY = tahun kalender, sama seperti sheet PS). */
export function quarterOf(month: number): number {
  return Math.floor((month - 1) / 3) + 1;
}

/** `2026-12` → `DEC-Q4-FY26`. Nilai tidak valid dikembalikan apa adanya. */
export function formatTargetClose(value: string): string {
  const match = TARGET_CLOSE_PATTERN.exec(value);
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const fy = String(year % 100).padStart(2, "0");
  return `${MONTHS[month - 1]}-Q${quarterOf(month)}-FY${fy}`;
}

const monthLabel = new Intl.DateTimeFormat("id-ID", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** Bulan untuk UI. Ekspor tetap mengikuti format sheet PS di formatTargetClose. */
export function targetCloseLabel(value: string): string {
  return TARGET_CLOSE_PATTERN.test(value)
    ? monthLabel.format(new Date(`${value}-01T00:00:00Z`))
    : value;
}

const fullMonthLabel = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function targetClosePeriod(value: string) {
  const match = TARGET_CLOSE_PATTERN.exec(value);
  if (!match) return null;
  const quarter = `Q${quarterOf(Number(match[2]))}`;
  const month = fullMonthLabel.format(new Date(`${value}-01T00:00:00Z`));
  return {
    quarter,
    description: `${month} (${quarter} FY${value.slice(2, 4)})`,
  };
}

/** Kuartal target close, mis. `2026-Q4`, untuk filter dan pengelompokan. */
export function targetCloseQuarter(value: string): string | null {
  const match = TARGET_CLOSE_PATTERN.exec(value);
  if (!match) return null;
  return `${match[1]}-Q${quarterOf(Number(match[2]))}`;
}

/** Bulan pertama dan terakhir satu kuartal `YYYY-Qn` (untuk filter rentang). */
export function quarterMonthRange(
  quarter: string,
): { from: string; to: string } | null {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!match) return null;
  const q = Number(match[2]);
  const first = (q - 1) * 3 + 1;
  const pad = (month: number) => String(month).padStart(2, "0");
  return {
    from: `${match[1]}-${pad(first)}`,
    to: `${match[1]}-${pad(first + 2)}`,
  };
}

/**
 * Baca target close dari file import. Menerima `YYYY-MM`, `YYYY-MM-DD`,
 * gaya sheet PS (`DEC-Q4-FY26`, `MAR-Q1FY26`), dan `Dec 2026`. Kosong = null.
 * Hasil `undefined` berarti tidak bisa dibaca.
 */
export function parseTargetClose(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return undefined;
    return `${raw.getUTCFullYear()}-${String(raw.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  const text = String(raw).trim().toUpperCase();
  if (text === "") return null;
  const iso = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const sheet = /^([A-Z]{3})\s*-?\s*Q[1-4]\s*-?\s*FY\s*(\d{2}|\d{4})$/.exec(
    text,
  );
  const named = /^([A-Z]{3})[A-Z]*\s+(\d{4})$/.exec(text);
  const found = sheet ?? named;
  if (!found) return undefined;
  const monthIndex = MONTHS.indexOf(found[1] as (typeof MONTHS)[number]);
  if (monthIndex < 0) return undefined;
  const yearText = found[2] ?? "";
  const year =
    yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

/** Jenis deal dari teks bebas ("New", "renewal", "Baru", "Perpanjangan"). */
export function parseDealType(raw: unknown): DealType | null | undefined {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().toLowerCase();
  if (text === "") return null;
  if (text === "new" || text === "baru") return "new";
  if (text === "renewal" || text === "perpanjangan") return "renewal";
  return undefined;
}

/** Saran distributor di form (dari sheet PS); nilai lain tetap boleh. */
export const DISTRIBUTOR_SUGGESTIONS = [
  "Tech Data",
  "Synnex Metrodata Indonesia",
] as const;
