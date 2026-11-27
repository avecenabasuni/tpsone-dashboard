import { env } from "cloudflare:workers";

/** Jumlah iterasi default property test yang butuh D1. */
export const DEFAULT_D1_RUNS = 20;

/**
 * Mengubah nilai `FC_RUNS` menjadi jumlah iterasi. Nilai kosong, bukan angka
 * bulat, atau tidak positif menghasilkan `DEFAULT_D1_RUNS`.
 */
export function parseRuns(raw: string | undefined): number {
  const value = (raw ?? "").trim();
  if (!/^\d+$/.test(value)) return DEFAULT_D1_RUNS;
  const runs = Number(value);
  return Number.isSafeInteger(runs) && runs > 0 ? runs : DEFAULT_D1_RUNS;
}

/**
 * Jumlah iterasi untuk `fc.assert(prop, { numRuns: d1Runs() })` di
 * `test/property/`. Diatur lewat environment variable `FC_RUNS` saat
 * menjalankan Vitest (diteruskan `vitest.config.ts` sebagai binding).
 */
export function d1Runs(): number {
  return parseRuns(env.FC_RUNS);
}
