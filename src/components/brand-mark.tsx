import { Radar } from "lucide-react";
import { cn } from "@/lib/utils";

/** Logo RADAR: ikon radar putih di lingkaran warna primer. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground",
        className,
      )}
    >
      <Radar className="size-[55%]" strokeWidth={2} />
    </span>
  );
}
