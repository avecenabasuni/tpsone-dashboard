// Pengenalan error dari D1 dan Drizzle.

const UNIQUE_VIOLATION = /UNIQUE constraint failed/i;
const FOREIGN_KEY_VIOLATION = /FOREIGN KEY constraint failed/i;

/** Apakah pesan error (atau salah satu `cause`-nya) cocok dengan pola. */
function matchesError(error: unknown, pattern: RegExp): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if (pattern.test(current.message)) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

/**
 * Apakah error berasal dari pelanggaran indeks unik (misalnya email ganda).
 * Drizzle membungkus error D1, jadi pesannya dicari sampai beberapa lapis
 * `cause`.
 */
export function isUniqueConstraintError(error: unknown): boolean {
  return matchesError(error, UNIQUE_VIOLATION);
}

/**
 * Apakah error berasal dari pelanggaran kunci asing, misalnya menghapus baris
 * yang masih dirujuk tabel lain.
 */
export function isForeignKeyError(error: unknown): boolean {
  return matchesError(error, FOREIGN_KEY_VIOLATION);
}
