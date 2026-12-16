import { useCountUp } from "@/hooks/use-count-up";

/**
 * Angka KPI yang bergulir ke nilainya. Pembaca layar hanya mendapat nilai
 * akhir, bukan angka antara selama animasi.
 */
export function AnimatedNumber({ value }: { value: number }) {
  const display = useCountUp(value);
  return (
    <>
      <span aria-hidden="true">
        {Math.round(display).toLocaleString("id-ID")}
      </span>
      <span className="sr-only">{value.toLocaleString("id-ID")}</span>
    </>
  );
}
