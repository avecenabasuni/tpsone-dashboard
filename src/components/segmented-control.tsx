import type { LucideIcon } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { trackSelection } from "@/lib/selection-motion";
import { cn } from "@/lib/utils";

// Keep the fill and its text together, including when options wrap on mobile.
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "default",
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; icon?: LucideIcon }[];
  label: string;
  size?: "sm" | "default";
  className?: string;
}) {
  return (
    <RadioGroup.Root
      ref={trackSelection}
      orientation="horizontal"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      aria-label={label}
      onKeyDownCapture={(event) => {
        // Radix defers focus until after keydown. A quick keyup can then
        // leave focus on an unchecked option. Commit both in this key event.
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
          return;
        const step =
          event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        const radios = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>(
            '[role="radio"]',
          ),
        );
        const index = radios.findIndex((item) => item === event.target);
        if (index < 0) return;
        event.preventDefault();
        event.stopPropagation();
        const next = radios[(index + step + radios.length) % radios.length];
        next?.focus();
        next?.click();
      }}
      className={cn(
        "relative isolate inline-flex w-fit items-center rounded-lg bg-raised p-1 ring-1 ring-inset ring-input",
        size === "sm" ? "h-9" : "h-10",
        className,
      )}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          data-segment={option.value}
          className={cn(
            "relative min-h-7 h-full whitespace-nowrap rounded-sm px-2 sm:px-3 font-medium text-muted-foreground control-focus data-[state=unchecked]:hover:text-foreground data-[state=checked]:bg-brand-gradient data-[state=checked]:text-brand-foreground",
            size === "sm" ? "text-xs" : "text-sm",
          )}
        >
          {option.icon ? (
            <span className="flex items-center gap-2">
              <option.icon aria-hidden className="size-4" />
              {option.label}
            </span>
          ) : (
            option.label
          )}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
