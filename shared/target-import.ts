// Baca tabel target dari file (XLSX/CSV): kolom Produk, Mata uang, Q1-Q4.
// Fungsi murni supaya bisa dites tanpa browser.
import type { DealCurrency } from "./schemas/project";
import { TARGET_AMOUNT_MAX } from "./schemas/targets";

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
