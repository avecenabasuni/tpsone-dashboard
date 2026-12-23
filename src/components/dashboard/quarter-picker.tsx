import { todayJakarta } from "@shared/dates";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  parseQuarter,
  type Quarter,
  quarterKey,
  quarterLabel,
  shiftQuarter,
} from "@/lib/dashboard-views";
import { cn } from "@/lib/utils";

/** Dua tahun ke belakang sampai akhir tahun depan, supaya target tahun depan terlihat. */
function quarterRange(): Quarter[] {
  const { year } = parseQuarter(undefined, todayJakarta());
  return Array.from({ length: 16 }, (_, index) =>
    shiftQuarter({ year: year - 2, quarter: 1 }, index),
  );
}

export function QuarterPicker({
  value,
  onChange,
  className,
}: {
  value: Quarter;
  onChange: (quarter: Quarter) => void;
  className?: string;
}) {
  const range = quarterRange();
  const index = range.findIndex((q) => quarterKey(q) === quarterKey(value));
  const step = (delta: number, label: string, Icon: typeof ChevronLeft) => {
    const next = index < 0 ? undefined : range[index + delta];
    return (
      <Button
        variant="outline"
        size="icon"
        aria-label={label}
        disabled={!next}
        onClick={() => next && onChange(next)}
      >
        <Icon />
      </Button>
    );
  };
  return (
    <div className={cn("flex items-center gap-2", className)}>
      {step(-1, "Kuartal sebelumnya", ChevronLeft)}
      <Select
        value={quarterKey(value)}
        onValueChange={(key) => onChange(parseQuarter(key, todayJakarta()))}
      >
        <SelectTrigger
          className="min-w-32 flex-1 sm:flex-none"
          aria-label="Pilih kuartal"
        >
          <SelectValue placeholder={quarterLabel(value)} />
        </SelectTrigger>
        <SelectContent>
          {range.map((quarter) => (
            <SelectItem key={quarterKey(quarter)} value={quarterKey(quarter)}>
              {quarterLabel(quarter)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {step(1, "Kuartal berikutnya", ChevronRight)}
    </div>
  );
}
