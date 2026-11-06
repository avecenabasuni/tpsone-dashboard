// Helper bersama script import CSV spreadsheet lama (sertifikasi, funnel).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** Nama TPS di spreadsheet → email personnel di dashboard. */
export const PERSONNEL_BY_CSV_NAME: Record<string, string> = {
  "Zoni Chandra": "zoni.chandra@berca.co.id",
  "Sandika Virgo": "sandika.virgo@berca.co.id",
  "Rizki Roihan Soeharto": "rizki.soeharto@berca.co.id",
  "M. Syawalludin": "muhammad.syawalludin@berca.co.id",
  "M. Adenan": "adenan.palamani@berca.co.id",
  "Imam CS": "imam.setiadi@berca.co.id",
  "Endra YP": "endra.prasetyo@berca.co.id",
  "B Gunawan": "bambang.gunawan@berca.co.id",
};

/** Akun yang tercatat sebagai pelaku di audit_log hasil import. */
export const ACTOR_EMAIL = "rizki.soeharto@berca.co.id";

export type CsvRow = { line: number; cells: string[] };

/** Parser CSV minimal: kutip ganda, kutip escaped, newline di dalam kutip. */
export function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowStart = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        if (c === "\n") line++;
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      cells.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      cells.push(field);
      rows.push({ line: rowStart, cells });
      cells = [];
      field = "";
      line++;
      rowStart = line;
    } else {
      field += c;
    }
  }
  if (field || cells.length > 0) {
    cells.push(field);
    rows.push({ line: rowStart, cells });
  }
  return rows;
}

/** Membaca file CSV UTF-8 (BOM dibuang). */
export function readCsv(path: string): CsvRow[] {
  return parseCsv(readFileSync(path, "utf8").replace(/^﻿/, ""));
}

/** Spasi dan newline beruntun jadi satu spasi. */
export function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/** ID berbentuk UUID dari hash isi, supaya import aman diulang. */
export function stableId(...parts: string[]): string {
  const hex = createHash("sha256").update(parts.join("\u0000")).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Literal SQL. String di-escape, null jadi NULL, boolean jadi 0/1. */
export function sqlValue(value: string | number | boolean | null): string {
  if (value === null) return "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

/** `INSERT OR IGNORE INTO table (kolom...) VALUES (...)`. */
export function insertSql(
  table: string,
  row: Record<string, string | number | boolean | null>,
): string {
  const columns = Object.keys(row);
  const values = columns.map((column) => sqlValue(row[column] ?? null));
  return `INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${values.join(", ")});`;
}

/**
 * Membaca output `wrangler d1 execute --json` (UTF-8, atau UTF-16 jika ditulis
 * redirect Windows PowerShell 5). Mengembalikan `results` tiap statement.
 */
export function readWranglerJson(path: string): Record<string, unknown>[][] {
  const buffer = readFileSync(path);
  const text =
    buffer[0] === 0xff && buffer[1] === 0xfe
      ? buffer.toString("utf16le")
      : buffer.toString("utf8");
  const json = JSON.parse(text.replace(/^﻿/, "").trim()) as {
    results: Record<string, unknown>[];
  }[];
  return json.map((entry) => entry.results);
}

/** Argumen `<a> <b> [--out <dir>]`. */
export function parseArgs(
  usage: string,
  defaultOut: string,
): { positional: string[]; outDir: string } {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const outDir = outIndex >= 0 ? args[outIndex + 1] : defaultOut;
  const positional =
    outIndex >= 0
      ? args.filter((_, i) => i !== outIndex && i !== outIndex + 1)
      : args;
  if (!outDir || positional.length < 2) {
    console.error(usage);
    process.exit(2);
  }
  return { positional, outDir };
}
