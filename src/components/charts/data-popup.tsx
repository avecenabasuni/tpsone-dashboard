import type { ComponentProps } from "react";
import { PopoverContent } from "@/components/ui/popover";
import { TooltipContent } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const dataPopup =
  "rounded-lg border glass-popup bg-popover px-4 py-3 text-popover-foreground text-sm leading-snug tabular-nums shadow-popover [overflow-wrap:anywhere]";

export function DataTooltip({
  className,
  ...props
}: ComponentProps<typeof TooltipContent>) {
  return (
    <TooltipContent
      {...props}
      hideArrow
      className={cn(dataPopup, "grid gap-1 text-left", className)}
    />
  );
}

export function DataPopover({
  className,
  ...props
}: ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      {...props}
      className={cn(dataPopup, "grid gap-2", className)}
    />
  );
}
