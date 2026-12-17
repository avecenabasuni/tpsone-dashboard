import { useCountUp } from "@/hooks/use-count-up";

const defaultFormat = (value: number) =>
  Math.round(value).toLocaleString("id-ID");

/**
 * Angka KPI yang bergulir ke nilainya. Pembaca layar hanya mendapat nilai
 * akhir, bukan angka antara selama animasi. `format` dipakai untuk angka
 * antara dan nilai akhir (misalnya Rupiah ringkas).
 */
export function AnimatedNumber({
  value,
  format = defaultFormat,
}: {
  value: number;
  format?: (value: number) => string;
}) {
  const display = useCountUp(value);
  return (
    <>
      <span aria-hidden="true">{format(display)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
