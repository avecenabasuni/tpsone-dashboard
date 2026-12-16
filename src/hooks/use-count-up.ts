import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";

/**
 * Nilai yang bergulir dari angka sebelumnya ke `target` (ease-out kubik).
 * Pertama kali dari 0; saat target berubah (mis. ganti bulan) dari angka yang
 * sedang tampil. Tanpa animasi bila pengguna memilih "kurangi gerakan".
 */
export function useCountUp(target: number, duration = 900): number {
  const reducedMotion = usePrefersReducedMotion();
  const [display, setDisplay] = useState(reducedMotion ? target : 0);
  const displayRef = useRef(display);

  useEffect(() => {
    const from = displayRef.current;
    if (reducedMotion || from === target) {
      displayRef.current = target;
      setDisplay(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      const next = from + (target - from) * eased;
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, reducedMotion]);

  return display;
}
