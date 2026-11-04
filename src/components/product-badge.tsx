import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Badge produk dengan warna dari `products.color`. Produk nonaktif tampil redup. */
export function ProductBadge({
  name,
  color,
  active = true,
  className,
}: {
  name: string;
  color: string;
  active?: boolean;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn("gap-1.5 font-normal", !active && "opacity-60", className)}
      title={active ? name : `${name} (nonaktif)`}
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      {name}
      {active ? null : (
        <span className="text-muted-foreground">· nonaktif</span>
      )}
    </Badge>
  );
}

/** Badge "Bundle" untuk project dengan 2 produk atau lebih. */
export function BundleBadge() {
  return (
    <Badge variant="secondary" className="font-normal">
      Bundle
    </Badge>
  );
}
