/**
 * Helper tanggal untuk zona waktu Asia/Jakarta.
 *
 * Aturan domain:
 * - Tanggal bisnis berupa string `YYYY-MM-DD` di zona Asia/Jakarta.
 * - Timestamp berupa epoch ms UTC.
 * - Jangan memakai `new Date()` mentah untuk logika tanggal bisnis; selalu
 *   lewat helper ini supaya hasilnya deterministik dan konsisten di timezone.
 */

export const JAKARTA_TIME_ZONE = "Asia/Jakarta";

/** String tanggal bisnis `YYYY-MM-DD`. */
export type IsoDate = string;

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: JAKARTA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Mengembalikan tanggal (`YYYY-MM-DD`) di Asia/Jakarta untuk epoch ms tertentu.
 * Default memakai waktu sekarang, tetapi service harus meneruskan `ctx.now`
 * supaya test deterministik.
 */
export function toJakartaDate(epochMs: number = Date.now()): IsoDate {
  // en-CA menghasilkan format YYYY-MM-DD.
  return dateFormatter.format(new Date(epochMs));
}

/** "Hari ini" sebagai tanggal bisnis Asia/Jakarta. */
export function todayJakarta(nowMs: number = Date.now()): IsoDate {
  return toJakartaDate(nowMs);
}

/**
 * Epoch ms awal hari (00:00 Asia/Jakarta) untuk sebuah tanggal bisnis.
 * Asia/Jakarta selalu UTC+7 tanpa DST.
 */
export function jakartaDayStartMs(date: IsoDate): number {
  return Date.parse(`${date}T00:00:00+07:00`);
}

/** Awal bulan (`YYYY-MM-01`) dari sebuah tanggal bisnis. */
export function startOfMonth(date: IsoDate): IsoDate {
  return `${date.slice(0, 7)}-01`;
}

/** Bulan (`YYYY-MM`) dari sebuah tanggal bisnis. */
export function monthOf(date: IsoDate): string {
  return date.slice(0, 7);
}

/**
 * Selisih hari penuh antara dua tanggal bisnis (`to - from`).
 * Dihitung dari komponen tanggal sehingga bebas dari pergeseran DST.
 */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const fromUtc = Date.parse(`${from}T00:00:00Z`);
  const toUtc = Date.parse(`${to}T00:00:00Z`);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

/** Tanggal bisnis `date` digeser `days` hari (negatif = mundur). */
export function addDays(date: IsoDate, days: number): IsoDate {
  const ms = Date.parse(`${date}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Apakah string cocok dengan pola tanggal bisnis `YYYY-MM-DD`. */
export function isIsoDate(value: string): value is IsoDate {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
