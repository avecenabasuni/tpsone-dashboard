// Pengenalan error dari D1 dan Drizzle.

const UNIQUE_VIOLATION = /UNIQUE constraint failed/i;

/**
 * Apakah error berasal dari pelanggaran indeks unik (misalnya email ganda).
 * Drizzle membungkus error D1, jadi pesannya dicari sampai beberapa lapis
 * `cause`.
 */
export function isUniqueConstraintError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if (UNIQUE_VIOLATION.test(current.message)) {
      return true;
    }
    current = current.cause;
  }
  return false;
}
