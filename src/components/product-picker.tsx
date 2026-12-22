import type { PersonnelProduct } from "@shared/types";
import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ProductBadge } from "./product-badge";

export type ProductGroup = {
  heading: string;
  products: PersonnelProduct[];
};

/** Cocokkan nama saja; `value` berisi ID yang tidak boleh ikut dicari. */
function matchName(_id: string, search: string, names?: string[]): number {
  const wanted = search.trim().toLowerCase();
  return names?.some((name) => name.toLowerCase().includes(wanted)) ? 1 : 0;
}

/** Daftar produk berkelompok dengan pencarian. */
function ProductList({
  groups,
  selected,
  onSelect,
}: {
  groups: ProductGroup[];
  selected: ReadonlySet<string>;
  onSelect: (id: string) => void;
}) {
  return (
    <Command filter={matchName}>
      <CommandInput placeholder="Cari produk" aria-label="Cari produk" />
      <CommandList className="max-h-56">
        <CommandEmpty>Tidak ada produk yang cocok.</CommandEmpty>
        {groups
          .filter((group) => group.products.length > 0)
          .map((group) => (
            <CommandGroup key={group.heading} heading={group.heading}>
              {group.products.map((product) => (
                <CommandItem
                  key={product.id}
                  value={product.id}
                  keywords={[product.name]}
                  aria-checked={selected.has(product.id)}
                  onSelect={() => onSelect(product.id)}
                >
                  <Check
                    className={cn(
                      selected.has(product.id) ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <ProductBadge
                    name={product.name}
                    color={product.color}
                    active={product.active}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
      </CommandList>
    </Command>
  );
}

/** Pilih beberapa produk; daftar selalu terbuka (dipakai di form project). */
export function ProductMultiPicker({
  groups,
  value,
  onChange,
}: {
  groups: ProductGroup[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const selected = new Set(value);
  const chosen = groups
    .flatMap((group) => group.products)
    .filter((product) => selected.has(product.id));
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-lg border border-input">
        <ProductList
          groups={groups}
          selected={selected}
          onSelect={(id) =>
            onChange(
              selected.has(id)
                ? value.filter((other) => other !== id)
                : [...value, id],
            )
          }
        />
      </div>
      <p className="text-muted-foreground text-xs" aria-live="polite">
        {chosen.length === 0
          ? "Belum ada produk dipilih."
          : `Dipilih: ${chosen.map((product) => product.name).join(", ")}`}
      </p>
    </div>
  );
}

/** Pilih satu produk lewat popover (baris tambah cepat). */
export function ProductCombobox({
  groups,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  groups: ProductGroup[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = groups
    .flatMap((group) => group.products)
    .find((product) => product.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label="Produk"
          disabled={disabled}
          className="min-w-0 justify-between border-input font-normal hover:border-input"
        >
          <span className={cn("truncate", !current && "text-muted-foreground")}>
            {current?.name ?? placeholder}
          </span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-0" align="start">
        <ProductList
          groups={groups}
          selected={new Set([value])}
          onSelect={(id) => {
            onChange(id);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
