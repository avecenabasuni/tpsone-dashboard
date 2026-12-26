import { ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function DisclosureChevron() {
  return (
    <ChevronDown
      aria-hidden="true"
      className="size-4.5 shrink-0 text-muted-foreground transition-[rotate,color] duration-150 ease-enterprise group-open/disclosure:rotate-180 group-open/disclosure:text-primary group-aria-expanded/disclosure:rotate-180 group-aria-expanded/disclosure:text-primary motion-reduce:transition-none"
    />
  );
}

export function Disclosure({
  label,
  children,
  className,
  ...props
}: ComponentProps<"details"> & { label: ReactNode }) {
  return (
    <details className={cn("group/disclosure min-w-0", className)} {...props}>
      <summary className="-mx-2 flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-2 py-1.5 text-foreground font-semibold text-sm outline-none transition-colors duration-150 hover:bg-raised focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
        <DisclosureChevron />
      </summary>
      {children}
    </details>
  );
}
