// Pola `LIKE` yang aman untuk D1.
//
// D1 membatasi panjang pola `LIKE` 50 byte. Input pencarian dipotong per byte
// UTF-8 (bukan per karakter), dan `%`, `_`, serta `\` di-escape supaya dibaca
// sebagai huruf biasa. Query wajib memakai `ESCAPE '\'`, lihat `containsLike`.
import { type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

/** Batas panjang pola `LIKE` di D1, dalam byte. */
export const D1_LIKE_MAX_BYTES = 50;

const encoder = new TextEncoder();

function byteLength(value: string): number {
  return encoder.encode(value).length;
}

/** Memotong teks ke `maxBytes` byte UTF-8 tanpa memotong di tengah karakter. */
export function truncateUtf8(value: string, maxBytes: number): string {
  let used = 0;
  let out = "";
  for (const char of value) {
    const size = byteLength(char);
    if (used + size > maxBytes) {
      break;
    }
    out += char;
    used += size;
  }
  return out;
}

/**
 * Pola `%<input>%` yang panjang totalnya tidak lebih dari 50 byte. Input
 * dipotong per karakter utuh, dan karakter escape tidak pernah terpisah dari
 * karakter yang di-escape.
 */
export function buildContainsPattern(input: string): string {
  const budget = D1_LIKE_MAX_BYTES - 2; // dua `%` di awal dan akhir
  let used = 0;
  let body = "";
  for (const char of truncateUtf8(input, D1_LIKE_MAX_BYTES)) {
    const piece =
      char === "%" || char === "_" || char === "\\" ? `\\${char}` : char;
    const size = byteLength(piece);
    if (used + size > budget) {
      break;
    }
    body += piece;
    used += size;
  }
  return `%${body}%`;
}

/** `column LIKE '%input%' ESCAPE '\'` dengan pola sebagai parameter. */
export function containsLike(column: SQLiteColumn, input: string): SQL {
  return sql`${column} LIKE ${buildContainsPattern(input)} ESCAPE '\\'`;
}
