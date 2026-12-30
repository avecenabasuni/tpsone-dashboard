import { ProductLogo } from "@/components/product-logo";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Badge produk dengan warna dari `products.color`. Produk nonaktif (atau
 * yang diberi `note`) tampil redup dengan keterangan.
 */
export function ProductBadge({
  name,
  color,
  active = true,
  note,
  className,
}: {
  name: string;
  color: string;
  active?: boolean;
  /** Keterangan, contoh "sudah dilepas". Default "nonaktif" jika tidak aktif. */
  note?: string;
  className?: string;
}) {
  const label = note ?? (active ? undefined : "nonaktif");
  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1.5 bg-raised font-normal",
        label && "opacity-60",
        className,
      )}
      title={label ? `${name} (${label})` : name}
    >
      <span style={{ color }} className="-mr-1.5 inline-flex">
        <ProductLogo name={name} />
      </span>
      {name}
      {label ? <span className="text-muted-foreground">({label})</span> : null}
    </Badge>
  );
}

/** Badge "Bundle" untuk project dengan 2 produk atau lebih. */
export function BundleBadge() {
  return <Badge className="font-normal">Bundle</Badge>;
}
