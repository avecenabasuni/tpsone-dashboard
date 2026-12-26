// Status expiry sertifikasi (requirements 8.6, design.md Metric Definitions).
// Agnostik runtime. `today` selalu diberikan pemanggil (hari ini di Asia/Jakarta).
import { addDays, type IsoDate } from "./dates";

/** Batas hari untuk status "Segera expired". */
export const EXPIRY_WARN_DAYS = 90;

export const EXPIRY_STATUSES = ["valid", "expiring", "expired"] as const;
export type ExpiryStatus = (typeof EXPIRY_STATUSES)[number];

export const EXPIRY_LABELS: Record<ExpiryStatus, string> = {
  valid: "Berlaku",
  expiring: "Segera berakhir",
  expired: "Kedaluwarsa",
};

/**
 * Status expiry. "Expired" jika expiry sebelum hari ini. "Segera expired" jika
 * expiry paling lambat hari ini + 90 hari. Selain itu "Berlaku". Expiry kosong
 * berarti tidak ada status (`null`).
 */
export function expiryStatus(
  expiry: IsoDate | null,
  today: IsoDate,
): ExpiryStatus | null {
  if (!expiry) {
    return null;
  }
  if (expiry < today) {
    return "expired";
  }
  if (expiry <= addDays(today, EXPIRY_WARN_DAYS)) {
    return "expiring";
  }
  return "valid";
}
