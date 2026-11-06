import { formatRupiah, formatUsd } from "@shared/format";
import { Input } from "@/components/ui/input";

/** Maksimal 15 digit supaya tetap di bawah `Number.MAX_SAFE_INTEGER`. */
const MAX_DIGITS = 15;

const FORMATTERS = { USD: formatUsd, IDR: formatRupiah } as const;
const PLACEHOLDERS = { USD: "US$0", IDR: "Rp0" } as const;

/**
 * Input uang. Nilai berupa integer (dolar atau rupiah penuh); tampilan memakai
 * format `id-ID` (contoh "US$25.000" atau "Rp25.916.857.000"). Karakter selain
 * angka diabaikan.
 */
export function MoneyInput({
  id,
  value,
  onChange,
  onBlur,
  invalid,
  currency = "USD",
}: {
  id?: string;
  value: number | undefined;
  onChange: (value: number) => void;
  onBlur?: () => void;
  invalid?: boolean;
  currency?: keyof typeof FORMATTERS;
}) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      className="text-right tabular-nums"
      placeholder={PLACEHOLDERS[currency]}
      aria-invalid={invalid || undefined}
      value={value ? FORMATTERS[currency](value) : ""}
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
