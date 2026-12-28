import type { ComponentProps, ReactElement } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function ActionHint({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side="bottom"
        sideOffset={6}
        className="max-w-[min(20rem,90vw)] [overflow-wrap:anywhere]"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Label yang sama untuk tooltip dan pembaca layar. */
export function IconAction({
  label,
  children,
  asChild,
  size = "icon",
  ...props
}: Omit<ComponentProps<typeof Button>, "size"> & {
  size?: "icon" | "icon-sm";
  label: string;
}) {
  return (
    <ActionHint label={label}>
      <Button
        asChild={asChild}
        type={asChild ? undefined : "button"}
        size={size}
        aria-label={label}
        {...props}
      >
        {children}
      </Button>
    </ActionHint>
  );
}
