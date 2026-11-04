// Pembatasan jumlah bound parameter D1.
//
// D1 menolak query dengan lebih dari 100 bound parameter. Insert banyak baris
// harus dipecah sesuai jumlah kolom per baris (tech.md, "Bulk insert").

/** Batas bound parameter per query D1. */
export const D1_MAX_BOUND_PARAMS = 100;

/**
 * Memecah `rows` menjadi potongan yang masing-masing memakai parameter tidak
 * lebih dari `D1_MAX_BOUND_PARAMS`.
 *
 * @param columnsPerRow jumlah kolom yang di-bind per baris.
 */
export function chunkRows<T>(rows: readonly T[], columnsPerRow: number): T[][] {
  const size = Math.max(1, Math.floor(D1_MAX_BOUND_PARAMS / columnsPerRow));
  const chunks: T[][] = [];
  for (let start = 0; start < rows.length; start += size) {
    chunks.push(rows.slice(start, start + size));
  }
  return chunks;
}
