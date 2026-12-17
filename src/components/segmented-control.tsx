import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type Thumb = { x: number; width: number };

/**
 * Pilihan tunggal berbentuk pill dengan "thumb" hitam yang bergeser ke item
 * aktif. Dibangun di atas Radix ToggleGroup, jadi navigasi keyboard (panah,
 * Tab) dan atribut ARIA tetap dari Radix.
 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "sm",
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  label: string;
  size?: "sm" | "default";
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<Thumb | null>(null);

  // Posisi thumb diukur dari item aktif; diukur ulang saat lebar berubah
  // (font selesai dimuat, layar diputar).
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const active = root.querySelector<HTMLElement>(
        `[data-segment="${CSS.escape(value)}"]`,
      );
      setThumb(
        active ? { x: active.offsetLeft, width: active.offsetWidth } : null,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [value]);

  return (
    <ToggleGroupPrimitive.Root
      ref={rootRef}
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      aria-label={label}
      className={cn(
        "relative isolate inline-flex w-fit items-center rounded-full bg-raised p-1",
        size === "sm" ? "h-9" : "h-10",
        className,
      )}
    >
      {thumb ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-1 left-0 -z-10 rounded-full bg-brand-gradient transition-[transform,width] duration-240 ease-enterprise motion-reduce:transition-none"
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.x}px)`,
          }}
        />
      ) : null}
      {options.map((option) => (
        <ToggleGroupPrimitive.Item
          key={option.value}
          value={option.value}
          data-segment={option.value}
          className={cn(
            "relative h-full whitespace-nowrap rounded-full px-3 font-medium text-muted-foreground outline-none transition-colors duration-240 ease-enterprise data-[state=off]:hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=on]:text-primary-foreground",
            size === "sm" ? "text-xs" : "px-4 text-sm",
          )}
        >
          {option.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
