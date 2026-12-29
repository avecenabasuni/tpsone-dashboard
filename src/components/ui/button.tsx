import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { useFieldAttributes } from "@/components/ui/field-context";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex touch-manipulation items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[color,background-color,border-color,filter,scale,box-shadow] duration-120 ease-enterprise motion-press disabled:pointer-events-none disabled:opacity-50 aria-busy:opacity-80 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 control-focus aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "bg-brand-gradient text-white shadow-[0_8px_22px_-10px_var(--brand-shadow)] hover:brightness-110 hover:shadow-[0_10px_26px_-8px_var(--brand-shadow)]",
        destructive: "bg-danger-fill text-white hover:brightness-95",
        outline:
          "border border-input bg-raised text-foreground hover:border-foreground/45 hover:bg-control-hover",
        secondary:
          "bg-secondary text-secondary-foreground dark:ring-1 dark:ring-inset dark:ring-input hover:bg-control-hover",
        ghost: "hover:bg-control-hover hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-5 py-2 has-[>svg]:px-4",
        sm: "h-8 rounded-md gap-1.5 px-3.5 has-[>svg]:px-3",
        lg: "h-11 px-6 has-[>svg]:px-5",
        icon: "size-10",
        "icon-sm": "size-8 rounded-md",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";
  const field = useFieldAttributes(props);

  return (
    <Comp
      data-slot="button"
      data-button-size={size ?? "default"}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
      {...field}
    />
  );
}

export { Button, buttonVariants };
