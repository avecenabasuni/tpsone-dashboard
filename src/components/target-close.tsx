import { targetCloseLabel, targetClosePeriod } from "@shared/deal-fields";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Pemilih bulan sudah menampilkan tanggalnya sendiri. */
export function TargetClose({
  value,
  quarterOnly = false,
}: {
  value: string;
  quarterOnly?: boolean;
}) {
  const period = targetClosePeriod(value);
  if (!period) return quarterOnly ? null : value;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time
          dateTime={value}
          title=""
          className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 align-middle tabular-nums"
        >
          {!quarterOnly && (
            <span aria-hidden="true" className="whitespace-nowrap">
              {targetCloseLabel(value)}
            </span>
          )}
          <Badge
            aria-hidden="true"
            variant="ghost"
            className="bg-foreground/[0.06] px-1 py-0 text-[11px] font-medium leading-4 text-foreground/75"
          >
            {period.quarter}
          </Badge>
          <span className="sr-only">{period.description}</span>
        </time>
      </TooltipTrigger>
      <TooltipContent sideOffset={5}>{period.description}</TooltipContent>
    </Tooltip>
  );
}
