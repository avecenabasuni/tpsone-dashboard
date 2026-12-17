import { useCallback, useState } from "react";

/**
 * Menandai elemen "sudah terlihat" sekali, saat pertama kali masuk viewport.
 * Dipakai bersama kelas `motion-reveal`: kartu di bawah lipatan baru beranimasi
 * ketika di-scroll ke sana, bukan saat halaman dimuat.
 */
export function useReveal<T extends Element>() {
  const [revealed, setRevealed] = useState(false);
  const ref = useCallback(
    (node: T | null) => {
      if (!node || revealed) return;
      if (typeof IntersectionObserver === "undefined") {
        setRevealed(true);
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setRevealed(true);
            observer.disconnect();
          }
        },
        // Batas atas diperluas jauh: elemen yang terlewati karena scroll cepat
        // (sudah di atas layar) tetap dianggap terlihat, tidak tersembunyi.
        { rootMargin: "100000px 0px -8% 0px" },
      );
      observer.observe(node);
      return () => observer.disconnect();
    },
    [revealed],
  );
  return {
    revealed,
    revealProps: { ref, "data-revealed": revealed ? "" : undefined },
  };
}
