import type { DealCurrency } from "@shared/schemas/project";
import type { MoneyPair } from "@shared/types";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatCompactMoney } from "@/lib/insights";

export function pickMoney(pair: MoneyPair, currency: DealCurrency): number {
  return currency === "IDR" ? pair.idr : pair.usd;
}

/**
 * Nilai dalam mata uang yang dipilih. Tanpa kurs, bagian bermata uang lain tidak
 * ikut terhitung, jadi disebut terpisah di `rest`.
 */
export function splitMoney(
  pair: MoneyPair,
  currency: DealCurrency,
  rate: number | null,
): { main: string; rest: string } {
  const other = currency === "IDR" ? "USD" : "IDR";
  const value = pickMoney(pair, currency);
  const outside = rate === null ? pickMoney(pair, other) : 0;
  if (outside === 0) {
    return { main: formatCompactMoney(value, currency), rest: "" };
  }
  return value === 0
    ? { main: formatCompactMoney(outside, other), rest: "" }
    : {
        main: formatCompactMoney(value, currency),
        rest: `+ ${formatCompactMoney(outside, other)}`,
      };
}

/** IDR bila ada angkanya; USD bila hanya USD yang terisi. */
export function defaultCurrency(pairs: readonly MoneyPair[]): DealCurrency {
  const idr = pairs.some((pair) => pair.idr > 0);
  return !idr && pairs.some((pair) => pair.usd > 0) ? "USD" : "IDR";
}

export function CurrencyToggle({
  value,
  onChange,
}: {
  value: DealCurrency;
  onChange: (value: DealCurrency) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={value}
      onValueChange={(next) => {
        if (next === "IDR" || next === "USD") onChange(next);
      }}
      aria-label="Mata uang"
    >
      <ToggleGroupItem value="IDR">Rp</ToggleGroupItem>
      <ToggleGroupItem value="USD">US$</ToggleGroupItem>
    </ToggleGroup>
  );
}
