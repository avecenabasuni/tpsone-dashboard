import type * as React from "react";
import { useFieldAttributes } from "@/components/ui/field-context";
import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  const field = useFieldAttributes(props);
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-raised px-4 py-2.5 text-base transition-[color,box-shadow,border-color] duration-150 ease-enterprise control-focus placeholder:text-muted-foreground focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm",
        className,
      )}
      {...props}
      {...field}
    />
  );
}

export { Textarea };
