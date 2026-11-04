import { formatRupiah } from "@shared/format";
import { Input } from "@/components/ui/input";

/** Maksimal 15 digit supaya tetap di bawah `Number.MAX_SAFE_INTEGER`. */
const MAX_DIGITS = 15;

/**
 * Input rupiah. Nilai berupa integer; tampilan memakai format `id-ID`
 * (contoh "Rp25.916.857.000"). Karakter selain angka diabaikan.
 */
export function MoneyInput({
  id,
  value,
  onChange,
  onBlur,
  invalid,
}: {
  id?: string;
  value: number | undefined;
  onChange: (value: number) => void;
  onBlur?: () => void;
  invalid?: boolean;
}) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      className="text-right tabular-nums"
      placeholder="Rp0"
      aria-invalid={invalid || undefined}
      value={value ? formatRupiah(value) : ""}
      onBlur={onBlur}
      onChange={(event) => {
        const digits = event.target.value
          .replace(/\D/g, "")
          .slice(0, MAX_DIGITS);
        onChange(digits === "" ? 0 : Number(digits));
      }}
    />
  );
}
