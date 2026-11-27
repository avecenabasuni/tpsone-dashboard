// Impor relatif (bukan alias @shared) supaya modul ini bisa diuji Vitest, yang tidak memetakan alias.
import { todayJakarta } from "../../shared/dates";

/** Nilai `month` untuk semua bulan (URL `?month=ALL`). */
export const ALL_MONTHS = "ALL";

/** Batas pemilih bulan: 24 bulan ke belakang dari bulan berjalan. */
export const MONTH_RANGE = 24;

/** Bulan berjalan (`YYYY-MM`) di Asia/Jakarta. */
export function currentMonth(): string {
  return todayJakarta().slice(0, 7);
}

/** Bulan `YYYY-MM` digeser `delta` bulan (negatif = mundur). */
export function shiftMonth(month: string, delta: number): string {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Label panjang bulan, contoh "November 2026". `ALL` menjadi "Semua bulan". */
export function monthLabel(month: string): string {
  if (month === ALL_MONTHS) return "Semua bulan";
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1, 1));
  return date.toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Bulan paling lama yang bisa dipilih. */
export function oldestMonth(): string {
  return shiftMonth(currentMonth(), -MONTH_RANGE);
}
