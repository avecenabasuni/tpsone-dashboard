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

/** Sebutkan kedua periode selama data sebelumnya masih terlihat. */
export function reportLoadingText(previous: string, next: string): string {
  const period = (month: string) =>
    month === ALL_MONTHS ? "semua periode" : monthLabel(month);
  return `Data untuk ${period(previous)} masih ditampilkan. Memuat laporan untuk ${period(next)}…`;
}

/** Label panjang bulan, contoh "November 2026". `ALL` menjadi "Semua periode". */
export function monthLabel(month: string): string {
  if (month === ALL_MONTHS) return "Semua periode";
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

/**
 * Bulan terakhir yang dilihat per halaman laporan (`dashboard`, `me`), di
 * memori selama tab terbuka. Link sidebar menuju `/dashboard` tanpa `?month`,
 * jadi tanpa ini pilihan bulan hilang setiap kali pindah halaman lalu kembali.
 */
const rememberedMonths = new Map<string, string>();

export function rememberMonth(page: string, month: string): void {
  rememberedMonths.set(page, month);
}

/**
 * Bulan yang perlu dipulihkan saat URL halaman tidak membawa `month`.
 * `undefined` jika belum pernah memilih atau pilihan terakhir bulan berjalan
 * (default URL).
 */
export function monthToRestore(page: string): string | undefined {
  const month = rememberedMonths.get(page);
  return month && month !== currentMonth() ? month : undefined;
}
