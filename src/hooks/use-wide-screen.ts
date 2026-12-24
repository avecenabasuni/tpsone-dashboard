import { useSyncExternalStore } from "react";

/** Sama dengan breakpoint `lg` Tailwind. */
const QUERY = "(min-width: 64rem)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * Untuk daftar yang punya dua bentuk: tabel di layar lebar, kartu di layar
 * kecil. Hanya bentuk yang tampil yang dirender, bukan dua-duanya lalu salah
 * satu disembunyikan lewat CSS.
 */
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => true,
  );
}
