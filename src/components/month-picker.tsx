import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ALL_MONTHS,
  currentMonth,
  monthLabel,
  oldestMonth,
  shiftMonth,
} from "@/lib/report-month";
import { cn } from "@/lib/utils";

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
      <ToggleGroup
        type="single"
        variant="outline"
        value={isAll ? "all" : "month"}
        onValueChange={(next) => {
          if (next === "month") onChange(current);
          if (next === "all") onChange(ALL_MONTHS);
        }}
        aria-label="Periode laporan"
      >
        <ToggleGroupItem value="month">Per bulan</ToggleGroupItem>
        <ToggleGroupItem value="all">Semua</ToggleGroupItem>
      </ToggleGroup>

      {isAll ? null : (
        <div className="flex min-w-0 flex-1 items-center rounded-md border shadow-xs sm:flex-none">
          <Button
            variant="ghost"
            size="icon"
            className="rounded-r-none"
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
                className="min-w-0 flex-1 rounded-none border-x"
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
            className="rounded-l-none"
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
