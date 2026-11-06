// Nilai turunan aging per project (design.md, "Metric Definitions").
//
// Semua fungsi murni: `today` dan ambang diterima sebagai parameter. Tidak ada
// pembacaan waktu di sini, sehingga test bisa memakai tanggal tetap.
import { daysBetween, type IsoDate } from "./dates";
import type { StageKey } from "./stages";

/**
 * Tanggal acuan aging. Project open dihitung sampai hari ini. Project closed
 * dibekukan di tanggal stage penutup (`close_won`/`close_lost`), sehingga Days
 * Since Update, Aging Card, dan Aging POC tidak bertambah lagi setelah close.
 */
export function agingReferenceDate(
  closedOn: IsoDate | null,
  today: IsoDate,
): IsoDate {
  return closedOn ?? today;
}

/**
 * Hari sejak Last Update. Last Update berupa tanggal bisnis, jadi selisihnya
 * selalu bilangan bulat (bisa negatif jika tanggal stage di masa depan).
 */
export function daysSinceUpdate(lastUpdate: IsoDate, today: IsoDate): number {
  return daysBetween(lastUpdate, today);
}

/**
 * Aging Card: hari ini dikurangi First Activity. Jika belum ada aktivitas,
 * tanggal `created_at` dipakai sebagai pengganti.
 */
export function agingCard(
  firstActivity: IsoDate | null,
  createdDate: IsoDate,
  today: IsoDate,
): number {
  return daysBetween(firstActivity ?? createdDate, today);
}

/**
 * Aging POC: (`poc_end` atau hari ini) dikurangi `poc_start`. Kosong jika
 * `poc_start` belum diisi.
 */
export function agingPoc(
  pocStart: IsoDate | null,
  pocEnd: IsoDate | null,
  today: IsoDate,
): number | null {
  if (pocStart === null) {
    return null;
  }
  return daysBetween(pocStart, pocEnd ?? today);
}

/** Project open yang Days Since Update-nya melewati `stale_days`. */
export function isStale(
  project: { isClosed: boolean; daysSinceUpdate: number },
  staleDays: number,
): boolean {
  return !project.isClosed && project.daysSinceUpdate > staleDays;
}

/**
 * POC aktif (stage `poc` dan belum close) yang Aging POC-nya melewati
 * `poc_warn_days`.
 */
export function isPocTooLong(
  project: {
    currentStage: StageKey | null;
    isClosed: boolean;
    agingPoc: number | null;
  },
  pocWarnDays: number,
): boolean {
  return (
    project.currentStage === "poc" &&
    !project.isClosed &&
    project.agingPoc !== null &&
    project.agingPoc > pocWarnDays
  );
}
