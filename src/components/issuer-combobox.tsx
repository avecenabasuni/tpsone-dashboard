import { ISSUER_MAX } from "@shared/schemas/certification";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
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

/**
 * Combobox penerbit: pilih penerbit yang sudah pernah dipakai, atau ketik nama
 * baru lalu pilih "Pakai ..." (requirements 8.7).
 */
export function IssuerCombobox({
  id,
  value,
  onChange,
  options,
  invalid,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  options: string[];
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const typed = search.trim();
  const isNew =
    typed !== "" &&
    !options.some((option) => option.toLowerCase() === typed.toLowerCase());

  const choose = (next: string) => {
    onChange(next.slice(0, ISSUER_MAX));
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          className="w-full justify-between border-input font-normal hover:border-input"
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value || "Pilih atau ketik penerbit"}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Pilih atau ketik penerbit"
        className="w-(--radix-popover-trigger-width) p-0"
        align="start"
      >
        <Command>
          <CommandInput
            placeholder="Cari atau ketik penerbit"
            value={search}
            onValueChange={setSearch}
            maxLength={ISSUER_MAX}
          />
          <CommandList>
            <CommandEmpty>Belum ada penerbit.</CommandEmpty>
            {isNew ? (
              <CommandGroup>
                <CommandItem
                  value={`__baru__ ${typed}`}
                  onSelect={() => choose(typed)}
                >
                  <Plus className="size-4" />
                  Pakai "{typed}"
                </CommandItem>
              </CommandGroup>
            ) : null}
            {options.length > 0 ? (
              <CommandGroup heading="Pernah Dipakai">
                {options.map((option) => (
                  <CommandItem
                    key={option}
                    value={option}
                    onSelect={() => choose(option)}
                  >
                    <Check
                      className={cn(
                        "size-4",
                        option === value ? "opacity-100" : "opacity-0",
                      )}
                    />
                    {option}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
