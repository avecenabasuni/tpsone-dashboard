import type { PersonnelProduct } from "@shared/types";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ProductBadge } from "./product-badge";

/**
 * Daftar centang produk. `products` berisi pilihan yang tampil; produk
 * nonaktif hanya ditampilkan jika sudah tercentang (data lama).
 */
export function ProductChecklist({
  idPrefix,
  products,
  value,
  onChange,
  disabled,
}: {
  idPrefix: string;
  products: PersonnelProduct[];
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const selected = new Set(value);
  const visible = products.filter((p) => p.active || selected.has(p.id));

  if (visible.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">Belum ada produk aktif.</p>
    );
  }

  return (
    <div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border p-3 sm:grid-cols-2">
      {visible.map((product) => {
        const id = `${idPrefix}-${product.id}`;
        return (
          <div key={product.id} className="flex items-center gap-2">
            <Checkbox
              id={id}
              checked={selected.has(product.id)}
              disabled={disabled}
              onCheckedChange={(checked) => {
                const next = new Set(selected);
                if (checked === true) {
                  next.add(product.id);
                } else {
                  next.delete(product.id);
                }
                onChange([...next]);
              }}
            />
            <Label htmlFor={id} className="font-normal">
              <ProductBadge
                name={product.name}
                color={product.color}
                active={product.active}
              />
            </Label>
          </div>
        );
      })}
    </div>
  );
}
