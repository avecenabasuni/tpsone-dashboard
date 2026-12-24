// Baca target dari file: workbook quota tahunan ("Quota Division 2027"),
// Hoshin Plan (realisasi per bulan), atau tabel sederhana Produk, Mata uang,
// Q1-Q4. Fungsi murni supaya bisa dites tanpa browser.
import {
  brandKey,
  defaultFiscalStart,
  findByBrand,
  knownAliases,
} from "./brands";
import { splitEvenly, sum } from "./hoshin";
import type { DealCurrency } from "./schemas/project";
import {
  TARGET_AMOUNT_MAX,
  TARGET_YEAR_MAX,
  TARGET_YEAR_MIN,
  type TargetPlanRow,
  USD_IDR_MAX,
  USD_IDR_MIN,
} from "./schemas/targets";
import type { TargetView } from "./types";

export const TARGET_IMPORT_HEADERS = [
  "Produk",
  "Mata uang",
  "Q1",
  "Q2",
  "Q3",
  "Q4",
] as const;

export type TargetImportRow = {
  /** Nomor baris di file (1 = baris pertama setelah judul). */
  line: number;
  product_name: string;
  currency: DealCurrency;
  q1: number;
  q2: number;
  q3: number;
  q4: number;
};

export type TargetImportResult = {
  rows: TargetImportRow[];
  errors: { line: number; message: string }[];
};

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

/** Angka target: menerima 1250000000, "1.250.000.000", "1,250,000,000", "Rp 1.250.000.000". */
export function parseTargetAmount(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  }
  const text = cell(value).replace(/^(rp|us\$|\$|usd|idr)\s*/i, "");
  if (text === "") return 0;
  if (!/^\d{1,3}([.,]\d{3})*$|^\d+$/.test(text)) return null;
  const amount = Number(text.replace(/[.,]/g, ""));
  return Number.isSafeInteger(amount) ? amount : null;
}

export function parseTargetTable(table: unknown[][]): TargetImportResult {
  const [header = [], ...body] = table;
  const index = (name: string) =>
    header.findIndex((h) => cell(h).toLowerCase() === name.toLowerCase());
  const columns = TARGET_IMPORT_HEADERS.map(index);
  const missing = TARGET_IMPORT_HEADERS.filter((_, i) => columns[i] === -1);
  if (missing.length > 0) {
    return {
      rows: [],
      errors: [{ line: 0, message: `Kolom tidak ada: ${missing.join(", ")}.` }],
    };
  }
  const rows: TargetImportRow[] = [];
  const errors: TargetImportResult["errors"] = [];
  body.forEach((raw, i) => {
    const line = i + 1;
    const get = (c: number) => raw[columns[c] ?? -1];
    const product = cell(get(0));
    if (product === "" && raw.every((v) => cell(v) === "")) return;
    if (product === "") {
      errors.push({ line, message: "Produk kosong." });
      return;
    }
    const currencyText = cell(get(1)).toUpperCase() || "IDR";
    if (currencyText !== "IDR" && currencyText !== "USD") {
      errors.push({ line, message: "Mata uang harus IDR atau USD." });
      return;
    }
    const amounts = [2, 3, 4, 5].map((c) => parseTargetAmount(get(c)));
    if (amounts.some((a) => a === null || a > TARGET_AMOUNT_MAX)) {
      errors.push({ line, message: "Q1-Q4 harus angka positif." });
      return;
    }
    const [q1, q2, q3, q4] = amounts as number[];
    rows.push({
      line,
      product_name: product,
      currency: currencyText,
      q1: q1 ?? 0,
      q2: q2 ?? 0,
      q3: q3 ?? 0,
      q4: q4 ?? 0,
    });
  });
  return { rows, errors };
}

export type WorkbookSheet = { name: string; rows: unknown[][] };

export type TargetFile = {
  kind: "quota" | "hoshin" | "quarters";
  /** Tahun target menurut file, `null` bila tidak tertulis. */
  year: number | null;
  usd_idr_rate: number | null;
  rows: TargetPlanRow[];
  errors: string[];
};

const ENGLISH_MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

function header(value: unknown): string {
  return cell(value).toLowerCase().replace(/\s+/g, " ");
}

/** Nominal bulat yang sah, atau `null` untuk sel kosong, teks, dan angka negatif. */
function money(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const amount = Math.round(value);
  return amount >= 0 && amount <= TARGET_AMOUNT_MAX ? amount : null;
}

export function yearIn(text: string): number | null {
  const year = Number(/(?:^|\D)(20\d{2})(?:\D|$)/.exec(text)?.[1]);
  return year >= TARGET_YEAR_MIN && year <= TARGET_YEAR_MAX ? year : null;
}

/** Laporkan brand yang tertulis lebih dari sekali; baris pertama yang dipakai. */
function withoutDuplicates(rows: TargetPlanRow[], errors: string[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = `${brandKey(row.product_name)}|${row.currency}`;
    if (seen.has(key)) {
      errors.push(`${row.product_name}: tertulis lebih dari sekali.`);
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** Sheet "Quota Division <tahun>": Product Name, Quota Principal USD, kurs di atas tabel. */
function parseQuota(sheets: readonly WorkbookSheet[]): TargetFile | null {
  for (const sheet of sheets) {
    if (!/quota division/i.test(sheet.name)) continue;
    const top = sheet.rows.findIndex((row) =>
      row.some((value) => header(value) === "quota principal usd"),
    );
    if (top < 0) continue;
    const titles = (sheet.rows[top] ?? []).map(header);
    const amountColumn = titles.indexOf("quota principal usd");
    const nameColumn = titles.indexOf("product name");
    if (nameColumn < 0) continue;
    const rate = sheet.rows
      .slice(0, top)
      .flat()
      .map(money)
      .find((n) => n !== null && n >= USD_IDR_MIN && n <= USD_IDR_MAX);
    const errors: string[] = [];
    const rows: TargetPlanRow[] = [];
    for (const row of sheet.rows.slice(top + 1)) {
      const name = cell(row[nameColumn]);
      // Baris subjudul dan baris total tidak punya nama produk.
      if (name === "") continue;
      const total = money(row[amountColumn]);
      if (total === null) {
        errors.push(`${name}: Quota Principal USD bukan angka.`);
        continue;
      }
      rows.push({
        product_name: name,
        currency: "USD",
        months: splitEvenly(total),
      });
    }
    return {
      kind: "quota",
      year: yearIn(sheet.name),
      usd_idr_rate: rate ?? null,
      rows: withoutDuplicates(rows, errors),
      errors,
    };
  }
  return null;
}

function fiscalMonth(value: unknown): string | null {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  // Tanggal Excel dibaca sebagai UTC tengah malam.
  return value.toISOString().slice(0, 7);
}

/** Hoshin Plan: judul dua baris, satu baris per brand, realisasi January-December. */
function parseHoshin(sheets: readonly WorkbookSheet[]): TargetFile | null {
  for (const sheet of sheets) {
    const second = sheet.rows.findIndex((row) => {
      const titles = row.map(header);
      return ENGLISH_MONTHS.every((month) => titles.includes(month));
    });
    if (second < 1) continue;
    const upper = (sheet.rows[second - 1] ?? []).map(header);
    const lower = (sheet.rows[second] ?? []).map(header);
    const column = (title: string) =>
      Math.max(upper.indexOf(title), lower.indexOf(title));
    const columns = {
      brand: column("brand"),
      tier: column("tier product"),
      start: column("start fy"),
      target: column("target principal"),
      ytd: upper.findIndex((title) => title.startsWith("ytd performance")),
      previous: lower.findIndex((title) => /^20\d{2} achievement$/.test(title)),
    };
    if (columns.brand < 0 || columns.target < 0) continue;
    const previousYear = yearIn(lower[columns.previous] ?? "");
    const year = previousYear === null ? null : previousYear + 1;
    if (lower[columns.ytd] === "idr") {
      return {
        kind: "hoshin",
        year,
        usd_idr_rate: null,
        rows: [],
        errors: [
          "File ini hasil export dalam Rupiah. Pilih US$ di Hoshin Plan, export ulang, lalu import file itu.",
        ],
      };
    }
    const months = ENGLISH_MONTHS.map((month) => lower.indexOf(month));
    const errors: string[] = [];
    const rows: TargetPlanRow[] = [];
    let tier: number | null = null;
    for (const row of sheet.rows.slice(second + 1)) {
      const name = cell(row[columns.brand]);
      if (name === "") continue;
      // Sel tier digabung: nilainya hanya ada di baris pertama grup.
      tier =
        Number(/^tier ([1-3])$/.exec(header(row[columns.tier]))?.[1]) || tier;
      const target = money(row[columns.target]);
      if (target === null) {
        errors.push(`${name}: Target Principal bukan angka.`);
        continue;
      }
      const unreadable = months.some(
        (c) => cell(row[c]) !== "" && money(row[c]) === null,
      );
      if (unreadable) {
        errors.push(`${name}: ada realisasi bulanan yang bukan angka positif.`);
        continue;
      }
      rows.push({
        product_name: name,
        currency: "USD",
        months: splitEvenly(target),
        actuals: months.map((c) => money(row[c]) ?? 0),
        tier,
        fy_start: fiscalMonth(row[columns.start]),
        principal_ytd: money(row[columns.ytd]),
        previous_actual: money(row[columns.previous]),
      });
    }
    return {
      kind: "hoshin",
      year,
      usd_idr_rate: null,
      rows: withoutDuplicates(rows, errors),
      errors,
    };
  }
  return null;
}

/** Kenali format file dari isinya. Format lain dibaca sebagai tabel Q1-Q4. */
export function parseTargetFile(sheets: readonly WorkbookSheet[]): TargetFile {
  const known = parseQuota(sheets) ?? parseHoshin(sheets);
  if (known) return known;
  const { rows, errors } = parseTargetTable(sheets[0]?.rows ?? []);
  const messages = errors.map((e) =>
    e.line > 0 ? `Baris ${e.line}: ${e.message}` : e.message,
  );
  return {
    kind: "quarters",
    year: null,
    usd_idr_rate: null,
    rows: withoutDuplicates(
      rows.map(({ product_name, currency, q1, q2, q3, q4 }) => ({
        product_name,
        currency,
        months: [q1, q2, q3, q4].flatMap((q) => splitEvenly(q, 3)),
      })),
      messages,
    ),
    errors: messages,
  };
}

export type TargetImportChange = {
  row: TargetPlanRow;
  status: "new" | "changed" | "same";
  /** Target yang akan diganti; namanya bisa berbeda dari nama di file. */
  current: TargetView | null;
  total: number;
};

/**
 * Bandingkan isi file dengan target yang tersimpan. Target baru diberi nama lain
 * dan awal FY bawaan. Pada target lama, pembagian bulan yang sudah diatur tidak
 * ditimpa selama total tahunannya sama.
 */
export function planTargetImport(
  file: TargetFile,
  items: readonly TargetView[],
  year: number,
): TargetImportChange[] {
  return file.rows.map((row) => {
    const months = row.months ?? [];
    const total = sum(months);
    const current =
      findByBrand(
        items.filter((item) => item.currency === row.currency),
        row.product_name,
      ) ?? null;
    if (!current) {
      return {
        status: "new",
        current,
        total,
        row: {
          ...row,
          aliases: knownAliases(row.product_name),
          fy_start: row.fy_start ?? defaultFiscalStart(row.product_name, year),
        },
      };
    }
    // File quota dan Hoshin hanya berisi total tahunan; file Q1-Q4 berisi pembagiannya.
    const sameTarget =
      file.kind === "quarters"
        ? months.every((amount, i) => amount === current.months[i])
        : total === current.total;
    const { months: _, ...rest } = row;
    const next: TargetPlanRow = sameTarget ? rest : row;
    const samePlan =
      (row.actuals ?? current.actuals).every(
        (amount, i) => amount === current.actuals[i],
      ) &&
      (
        [
          "tier",
          "fy_start",
          "principal_ytd",
          "previous_actual",
          "usd_idr_rate",
        ] as const
      ).every((key) => row[key] === undefined || row[key] === current[key]);
    return {
      status: sameTarget && samePlan ? "same" : "changed",
      current,
      total,
      row: next,
    };
  });
}
