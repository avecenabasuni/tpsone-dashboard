import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { IconAction } from "@/components/icon-action";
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
  { value: "month", label: "Per Bulan" },
  { value: "all", label: "Semua" },
];
const PERSONAL_PERIODS: typeof PERIOD_OPTIONS = [
  { value: "month", label: "Bulanan" },
  { value: "all", label: monthLabel(ALL_MONTHS) },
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
 * Pemilih bulan laporan: "Per Bulan" (dengan navigasi bulan) atau "Semua".
 * `value` berupa `YYYY-MM` atau `ALL`.
 */
export function MonthPicker({
  value,
  onChange,
  className,
  personal = false,
  compact = false,
}: {
  value: string;
  onChange: (month: string) => void;
  className?: string;
  personal?: boolean;
  compact?: boolean;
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
      {!compact && (
        <SegmentedControl
          size="default"
          value={isAll ? "all" : "month"}
          onChange={(next) => onChange(next === "all" ? ALL_MONTHS : current)}
          options={personal ? PERSONAL_PERIODS : PERIOD_OPTIONS}
          className={
            personal ? "hidden sm:flex [&_button]:min-w-24" : undefined
          }
          label="Periode Laporan"
        />
      )}
      {personal && (
        <label className="relative order-last min-w-0 sm:hidden">
          <select
            aria-label="Periode Laporan"
            className={cn(
              "h-10 appearance-none rounded-lg border border-input bg-raised pl-3 pr-8 font-medium text-sm control-focus",
              !isAll && "w-28",
            )}
            value={isAll ? "all" : "month"}
            onChange={(event) =>
              onChange(event.target.value === "all" ? ALL_MONTHS : current)
            }
          >
            {PERSONAL_PERIODS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute top-3 right-2 size-4 text-muted-foreground"
            aria-hidden
          />
        </label>
      )}

      {isAll && !compact ? null : (
        <div
          className={
            compact
              ? "flex h-10 min-w-0 items-center rounded-lg bg-raised ring-1 ring-inset ring-input"
              : personal
                ? "flex min-w-[204px] flex-1 items-center rounded-lg bg-raised py-1 ring-1 ring-inset ring-input sm:min-w-56 sm:flex-none"
                : "flex w-full min-w-0 items-center rounded-lg bg-raised py-1 ring-1 ring-inset ring-input sm:w-auto"
          }
        >
          {!isAll && (
            <IconAction
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              label="Bulan sebelumnya"
              disabled={value <= oldest}
              onClick={() => onChange(shiftMonth(value, -1))}
            >
              <ChevronLeft />
            </IconAction>
          )}
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                className={
                  compact
                    ? "h-10 min-w-0 flex-1 gap-1 px-1 sm:px-2"
                    : personal
                      ? "h-8 min-w-0 flex-1 px-0"
                      : "h-8 min-w-0 flex-1 gap-2 px-2"
                }
                aria-label="Pilih bulan"
              >
                {!personal && (
                  <Calendar
                    className={compact ? "hidden sm:block" : undefined}
                  />
                )}
                {compact && !isAll ? (
                  <>
                    <span className="sm:hidden">
                      {MONTH_SHORT[Number(value.slice(5)) - 1]}{" "}
                      {value.slice(0, 4)}
                    </span>
                    <span className="hidden sm:inline">
                      {monthLabel(value)}
                    </span>
                  </>
                ) : (
                  <span className="truncate">{monthLabel(value)}</span>
                )}
                {!personal && (
                  <ChevronDown
                    className={
                      compact ? "hidden sm:block" : "text-muted-foreground"
                    }
                  />
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              aria-label="Pilih bulan"
              align="center"
              collisionPadding={16}
              className="flex max-h-[var(--radix-popover-content-available-height)] overflow-y-auto w-[268px] flex-col gap-3 p-3"
            >
              {compact && (
                <Button
                  variant={isAll ? "default" : "outline"}
                  onClick={() => pick(ALL_MONTHS)}
                >
                  {monthLabel(ALL_MONTHS)}
                </Button>
              )}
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
          {!isAll && (
            <IconAction
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              label="Bulan berikutnya"
              disabled={value >= current}
              onClick={() => onChange(shiftMonth(value, 1))}
            >
              <ChevronRight />
            </IconAction>
          )}
        </div>
      )}
    </div>
  );
}
