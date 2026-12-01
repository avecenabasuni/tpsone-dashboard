/**
 * Menyamakan fase animasi badge "Baru" (gradien, kilau, denyut) di sidebar
 * dan di halaman Changelog. Tanpa ini, elemen yang baru dipasang (misalnya
 * label di halaman Changelog setelah pindah halaman) memulai animasinya dari
 * awal sehingga kilaunya tidak bareng dengan badge sidebar. Semua animasi
 * `changelog-new-*` dipatok ke awal timeline dokumen, jadi fasenya selalu
 * sama. Dipanggil di frame berikutnya supaya animasi CSS sudah dibuat.
 */
export function syncChangelogBadgeAnimations(): () => void {
  if (typeof document === "undefined" || !document.getAnimations) {
    return () => {};
  }
  const frame = requestAnimationFrame(() => {
    for (const animation of document.getAnimations()) {
      if (
        animation instanceof CSSAnimation &&
        animation.animationName.startsWith("changelog-new-")
      ) {
        animation.startTime = 0;
      }
    }
  });
  return () => cancelAnimationFrame(frame);
}
