/**
 * Format tampilan untuk angka dan tanggal dengan locale `id-ID`.
 * Zona waktu bisnis Asia/Jakarta.
 */

import { type IsoDate, JAKARTA_TIME_ZONE } from "./dates";

const rupiahFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/**
 * Format rupiah. Nilai disimpan sebagai integer (rupiah penuh).
 * Contoh: 25916857000 -> "Rp25.916.857.000".
 */
export function formatRupiah(amount: number): string {
  return rupiahFormatter.format(amount);
}

const usdFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/**
 * Format dolar AS. Deal value disimpan sebagai integer (dolar penuh).
 * Contoh: 25000 -> "US$25.000".
 */
export function formatUsd(amount: number): string {
  return usdFormatter.format(amount);
}

/** Deal value sesuai mata uang project, contoh "Rp1.250.000.000" atau "US$85.000". */
export function formatDealValue(
  amount: number,
  currency: "IDR" | "USD",
): string {
  return currency === "IDR" ? formatRupiah(amount) : formatUsd(amount);
}

const longDateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: JAKARTA_TIME_ZONE,
  day: "numeric",
  month: "long",
  year: "numeric",
});

/**
 * Format tanggal bisnis `YYYY-MM-DD` menjadi teks `id-ID`.
 * Contoh: "2026-05-01" -> "1 Mei 2026".
 */
export function formatTanggal(date: IsoDate): string {
  // Ditafsirkan sebagai tengah hari UTC agar aman dari pergeseran zona waktu
  // saat dikonversi ke Asia/Jakarta.
  return longDateFormatter.format(new Date(`${date}T12:00:00Z`));
}

const numberFormatter = new Intl.NumberFormat("id-ID");

/** Format angka biasa dengan pemisah ribuan `id-ID`. */
export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}
