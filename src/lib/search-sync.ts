/**
 * Nilai `q` baru untuk URL dari isi kotak cari (sudah di-debounce), atau
 * `null` bila URL tidak perlu diubah. Navigasi hanya terjadi saat isi kotak
 * berbeda dari URL; kalau tidak, efek yang ikut jalan karena hal lain
 * (mis. pindah halaman) tidak boleh menavigasi sama sekali.
 */
export function nextSearchQuery(
  input: string,
  urlQ: string | undefined,
): { q: string | undefined } | null {
  const next = input.trim() || undefined;
  return next === urlQ ? null : { q: next };
}
