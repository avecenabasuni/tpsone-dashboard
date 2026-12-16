import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  ALL_MONTHS,
  currentMonth,
  monthLabel,
  oldestMonth,
  shiftMonth,
} from "@/lib/report-month";
import { cn } from "@/lib/utils";

const PERIOD_OPTIONS: { value: "month" | "all"; label: string }[] = [
  { value: "month", label: "Per bulan" },
  { value: "all", label: "Semua" },
];

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

/**
 * Pemilih bulan laporan: "Per bulan" (dengan navigasi bulan) atau "Semua".
 * `value` berupa `YYYY-MM` atau `ALL`.
 */
export function MonthPicker({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (month: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const isAll = value === ALL_MONTHS;
  const current = currentMonth();
  const oldest = oldestMonth();
  // Semua tahun yang tersentuh rentang (24 bulan bisa mencakup tiga tahun kalender).
  const years: number[] = [];
  for (
    let year = Number(current.slice(0, 4));
    year >= Number(oldest.slice(0, 4));
    year--
  ) {
    years.push(year);
  }

  const pick = (month: string) => {
    onChange(month);
    setOpen(false);
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <SegmentedControl
        size="default"
        value={isAll ? "all" : "month"}
        onChange={(next) => onChange(next === "all" ? ALL_MONTHS : current)}
        options={PERIOD_OPTIONS}
        label="Periode laporan"
      />

      {isAll ? null : (
        // Pill hitam: panah di kiri-kanan, bulan aktif di pill putih.
        <div className="flex w-full min-w-0 items-center gap-1 rounded-full bg-primary p-1 text-primary-foreground sm:w-auto">
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            aria-label="Bulan sebelumnya"
            disabled={value <= oldest}
            onClick={() => onChange(shiftMonth(value, -1))}
          >
            <ChevronLeft />
          </Button>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                className="h-8 min-w-0 flex-1 bg-primary-foreground text-primary hover:bg-primary-foreground/90 hover:text-primary"
                aria-label="Pilih bulan"
              >
                <Calendar />
                <span className="truncate">{monthLabel(value)}</span>
                <ChevronDown className="text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="center"
              collisionPadding={16}
              className="flex w-[268px] flex-col gap-3 p-3"
            >
              {years.map((year) => (
                <div key={year} className="flex flex-col gap-1.5">
                  <span className="font-medium text-sm">{year}</span>
                  <div className="grid grid-cols-4 gap-1">
                    {MONTH_SHORT.map((label, index) => {
                      const month = `${year}-${String(index + 1).padStart(2, "0")}`;
                      return (
                        <Button
                          key={month}
                          size="sm"
                          variant={month === value ? "default" : "ghost"}
                          disabled={month > current || month < oldest}
                          onClick={() => pick(month)}
                        >
                          {label}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <Separator />
              <Button
                size="sm"
                variant="outline"
                className="self-start"
                onClick={() => pick(current)}
              >
                Bulan ini
              </Button>
            </PopoverContent>
          </Popover>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
            aria-label="Bulan berikutnya"
            disabled={value >= current}
            onClick={() => onChange(shiftMonth(value, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}
