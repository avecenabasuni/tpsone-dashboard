import { useCallback, useSyncExternalStore } from "react";

/** Sama dengan breakpoint `lg` Tailwind. */
const QUERY = "(min-width: 64rem)";

/**
 * Untuk daftar yang punya dua bentuk: tabel di layar lebar, kartu di layar
 * kecil. Hanya bentuk yang tampil yang dirender, bukan dua-duanya lalu salah
 * satu disembunyikan lewat CSS.
 */
export function useWideScreen(query = QUERY): boolean {
  return useSyncExternalStore(
    useCallback(
      (onChange) => {
        const media = window.matchMedia(query);
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
      },
      [query],
    ),
    () => window.matchMedia(query).matches,
    () => true,
  );
}
