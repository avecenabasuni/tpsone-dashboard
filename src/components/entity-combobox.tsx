import { normalizeName } from "@shared/normalize";
import { type QueryKey, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronsUpDown, Plus, X } from "lucide-react";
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
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { toastError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

export type EntityOption = {
  id: string;
  label: string;
  /** Teks kecil di samping label, contoh kode divisi. */
  hint?: string;
  /** `normalized_name` dari server, untuk mendeteksi entri yang sudah ada. */
  normalized?: string;
};

export type EntityComboboxProps = {
  id?: string;
  value: EntityOption | null;
  onChange: (option: EntityOption | null) => void;
  placeholder: string;
  searchPlaceholder?: string;
  /** Query key untuk satu kata kunci pencarian. */
  queryKey: (q: string) => QueryKey;
  /** Mengambil maksimal 20 entri yang cocok dengan kata kunci. */
  search: (q: string) => Promise<EntityOption[]>;
  /**
   * Membuat entri baru (find-or-create). Jika tidak diisi, opsi "Tambah baru"
   * tidak muncul. `choiceId` berisi pilihan dari `createChoices`.
   */
  onCreate?: (name: string, choiceId?: string) => Promise<EntityOption>;
  /** Langkah pilihan tambahan sebelum membuat entri, contoh divisi sales. */
  createChoices?: { title: string; options: EntityOption[] };
  /** Entri yang tidak boleh dipilih, contoh sumber merge. */
  excludeId?: string;
  allowClear?: boolean;
  disabled?: boolean;
  invalid?: boolean;
};

/**
 * Combobox "cari atau tambah baru" berbasis shadcn Command + Popover.
 * Pencarian di-debounce dan dijalankan server (maks 20 hasil). Jika nama yang
 * diketik belum ada (dibandingkan lewat `normalizeName`), muncul opsi
 * "Tambah baru" yang memakai endpoint find-or-create.
 */
export function EntityCombobox({
  id,
  value,
  onChange,
  placeholder,
  searchPlaceholder = "Ketik untuk mencari...",
  queryKey,
  search,
  onCreate,
  createChoices,
  excludeId,
  allowClear = false,
  disabled = false,
  invalid = false,
}: EntityComboboxProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [pendingName, setPendingName] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const term = useDebouncedValue(input.trim(), 250);

  const { data = [], isFetching } = useQuery({
    queryKey: queryKey(term),
    queryFn: () => search(term),
    enabled: open,
    staleTime: 30_000,
  });
  const options = data.filter((option) => option.id !== excludeId);

  const typed = input.trim();
  const typedNormalized = normalizeName(typed);
  const exactExists = options.some(
    (option) =>
      (option.normalized ?? normalizeName(option.label)) === typedNormalized,
  );
  const canCreate =
    onCreate !== undefined && typedNormalized !== "" && !exactExists;

  function close() {
    setOpen(false);
    setInput("");
    setPendingName(null);
  }

  async function create(name: string, choiceId?: string) {
    if (!onCreate) return;
    setCreating(true);
    try {
      const created = await onCreate(name, choiceId);
      onChange(created);
      close();
    } catch (error) {
      toastError(error);
    } finally {
      setCreating(false);
    }
  }

  function startCreate() {
    if (createChoices) {
      setPendingName(typed);
    } else {
      void create(typed);
    }
  }

  return (
    <div className="flex items-center gap-1">
      <Popover
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
      >
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={invalid || undefined}
            disabled={disabled}
            className="w-full justify-between font-normal"
          >
            <span className={cn("truncate", !value && "text-muted-foreground")}>
              {value ? value.label : placeholder}
              {value?.hint ? (
                <span className="ml-1.5 text-muted-foreground text-xs">
                  {value.hint}
                </span>
              ) : null}
            </span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-(--radix-popover-trigger-width) min-w-72 p-0"
          align="start"
        >
          {pendingName !== null && createChoices ? (
            <Command>
              <div className="flex items-center gap-2 border-b px-2 py-2 text-sm">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label="Kembali"
                  onClick={() => setPendingName(null)}
                >
                  <ArrowLeft />
                </Button>
                <span className="truncate">
                  {createChoices.title} untuk "{pendingName}"
                </span>
              </div>
              <CommandList>
                <CommandGroup>
                  {createChoices.options.map((choice) => (
                    <CommandItem
                      key={choice.id}
                      value={choice.id}
                      disabled={creating}
                      onSelect={() => void create(pendingName, choice.id)}
                    >
                      {choice.label}
                      {choice.hint ? (
                        <span className="ml-auto text-muted-foreground text-xs">
                          {choice.hint}
                        </span>
                      ) : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          ) : (
            <Command shouldFilter={false}>
              <CommandInput
                placeholder={searchPlaceholder}
                value={input}
                onValueChange={setInput}
              />
              <CommandList>
                <CommandEmpty>
                  {isFetching ? "Mencari..." : "Tidak ada entri yang cocok."}
                </CommandEmpty>
                {options.length > 0 ? (
                  <CommandGroup
                    heading={typed ? "Entri yang mirip" : undefined}
                  >
                    {options.map((option) => (
                      <CommandItem
                        key={option.id}
                        value={option.id}
                        onSelect={() => {
                          onChange(option);
                          close();
                        }}
                      >
                        <Check
                          className={cn(
                            value?.id === option.id
                              ? "opacity-100"
                              : "opacity-0",
                          )}
                        />
                        <span className="truncate">{option.label}</span>
                        {option.hint ? (
                          <span className="ml-auto text-muted-foreground text-xs">
                            {option.hint}
                          </span>
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ) : null}
                {canCreate ? (
                  <CommandGroup>
                    <CommandItem
                      value="__create__"
                      disabled={creating}
                      onSelect={startCreate}
                    >
                      <Plus />
                      Tambah baru "{typed}"
                    </CommandItem>
                  </CommandGroup>
                ) : null}
              </CommandList>
            </Command>
          )}
        </PopoverContent>
      </Popover>
      {allowClear && value && !disabled ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Kosongkan pilihan"
          onClick={() => onChange(null)}
        >
          <X />
        </Button>
      ) : null}
    </div>
  );
}
