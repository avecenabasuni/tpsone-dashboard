import { Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { FilterField } from "@/components/filter-field";
import { Button } from "@/components/ui/button";
import { DateInput, displayDate } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Field = {
  label: string;
  value?: string;
  onChange: (value: string) => void;
} & (
  | { type: "date" }
  | {
      type?: "select";
      allLabel: string;
      options: { value: string; label: string }[];
    }
);

function selection(field: Field) {
  if (field.type === "date") return displayDate(field.value ?? "");
  return field.options.find((option) => option.value === field.value)?.label;
}

export function RecordSearch({
  value = "",
  label,
  placeholder = label,
  apply,
  fields,
  reset,
}: {
  value?: string;
  label: string;
  placeholder?: string;
  apply: (next: string) => void;
  fields: Field[];
  reset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  const timer = useRef<number | undefined>(undefined);
  const active = fields.filter((field) => field.value);
  useEffect(() => {
    setDraft(value);
    return () => window.clearTimeout(timer.current);
  }, [value]);
  const submit = (next: string) => {
    window.clearTimeout(timer.current);
    if (next.trim() !== value) apply(next.trim());
  };
  const clear = () => {
    setDraft("");
    submit("");
    input.current?.focus();
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <search aria-label={label} className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            ref={input}
            type="search"
            className="pl-10 pr-9 placeholder-shown:pr-2 [&::-webkit-search-cancel-button]:hidden"
            maxLength={200}
            aria-label={label}
            placeholder={placeholder}
            value={draft}
            onChange={(event) => {
              const next = event.target.value;
              setDraft(next);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => submit(next), 300);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") submit(draft);
              if (event.key === "Escape" && draft) {
                event.preventDefault();
                clear();
              }
            }}
          />
          {draft && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Hapus pencarian"
              className="absolute right-0 top-0"
              onClick={clear}
            >
              <X />
            </Button>
          )}
        </search>
        <Button
          variant="outline"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="aria-expanded:bg-secondary"
        >
          <SlidersHorizontal /> Filter
          {active.length ? ` (${active.length})` : ""}
        </Button>
      </div>
      <div
        id={id}
        hidden={!open}
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3 max-sm:[&>*:nth-child(5)]:col-span-full [&[hidden]]:hidden"
      >
        {fields.map((field) => (
          <FilterField key={field.label} label={field.label}>
            {field.type === "date" ? (
              <DateInput
                aria-label={field.label + " tanggal"}
                value={field.value ?? ""}
                onValueChange={field.onChange}
              />
            ) : (
              <Select
                value={field.value || "all"}
                onValueChange={field.onChange}
              >
                <SelectTrigger
                  aria-label={`Filter ${field.label}`}
                  className="w-full max-sm:px-2"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{field.allLabel}</SelectItem>
                  {field.options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FilterField>
        ))}
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {active.map((field) => (
            <Button
              key={field.label}
              variant="outline"
              size="sm"
              className="max-w-full"
              onClick={() => field.onChange("")}
              aria-label={`Hapus filter ${field.label} ${selection(field) ?? ""}`}
            >
              <span className="truncate">
                {field.label}
                {selection(field) && `: ${selection(field)}`}
              </span>
              <X />
            </Button>
          ))}
          {(active.length > 1 || value) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                window.clearTimeout(timer.current);
                setDraft("");
                reset();
              }}
            >
              Reset semua
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
