import { Columns3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
export function ColumnChooser({
  columns,
  compact,
  compactLabel,
  hidden,
  onChange,
}: {
  columns: readonly { id: string; label: string }[];
  compact: string[];
  compactLabel: string;
  hidden: readonly string[];
  onChange: (hidden: string[]) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label="Pilih kolom"
          variant="outline"
          className="hidden border-border lg:inline-flex"
        >
          <Columns3 />
          Kolom
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto"
      >
        <DropdownMenuItem onSelect={() => onChange(compact)}>
          {compactLabel}
        </DropdownMenuItem>
        {hidden.length > 0 ? (
          <DropdownMenuItem onSelect={() => onChange([])}>
            Tampilkan semua kolom
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
          Kolom yang tampil di tabel
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {columns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column.id}
            checked={!hidden.includes(column.id)}
            // Menu tetap terbuka supaya bisa memilih beberapa kolom sekaligus.
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? hidden.filter((id) => id !== column.id)
                  : [...hidden, column.id],
              )
            }
          >
            {column.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
