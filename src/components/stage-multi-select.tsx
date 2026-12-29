import { STAGES, type StageKey } from "@shared/stages";
import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { StageChip } from "@/components/stage-chip";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Stage dalam urutan `order`, sama seperti timeline. */
const ORDERED_STAGES = [...STAGES].sort((a, b) => a.order - b.order);

/**
 * Pilih banyak stage lewat Popover dan Command. Setiap opsi tampil sebagai
 * `StageChip` dengan tanda centang. Chip yang terpilih tampil di tombol pemicu.
 * Nilainya diurutkan mengikuti `order` stage.
 */
export function StageMultiSelect({
  id,
  value,
  onChange,
  invalid,
}: {
  id?: string;
  value: StageKey[];
  onChange: (next: StageKey[]) => void;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = new Set(value);

  const toggle = (key: StageKey) => {
    onChange(
      selected.has(key)
        ? value.filter((item) => item !== key)
        : [...value, key],
    );
  };

  const chosen = ORDERED_STAGES.filter((stage) => selected.has(stage.key));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          className="h-auto min-h-9 w-full justify-between gap-2 border-input py-1.5 font-normal hover:border-input"
        >
          <span className="flex flex-wrap items-center gap-1">
            {chosen.length === 0 ? (
              <span className="text-muted-foreground">Pilih stage</span>
            ) : (
              chosen.map((stage) => (
                <StageChip key={stage.key} stage={stage.key} />
              ))
            )}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Pilih stage"
        className="w-(--radix-popover-trigger-width) p-0"
        align="start"
      >
        <Command>
          <CommandList>
            <CommandEmpty>Stage tidak ditemukan.</CommandEmpty>
            {ORDERED_STAGES.map((stage) => {
              const checked = selected.has(stage.key);
              return (
                <CommandItem
                  key={stage.key}
                  value={stage.key}
                  onSelect={() => toggle(stage.key)}
                >
                  <Check
                    className={cn(
                      "size-4 shrink-0",
                      checked ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <StageChip stage={stage.key} />
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
