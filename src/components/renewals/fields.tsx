import { useState } from "react";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PROJECT_LABELS } from "@/lib/project-labels";
import type { Currency } from "@/lib/renewals";

export function Choice({
  id,
  label,
  value,
  options,
  onChange,
  placeholder,
  required = false,
  disabled = false,
  error,
}: {
  id: string;
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <FormField id={id} label={label} required={required} error={error}>
      <Select
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        name={id}
      >
        <SelectTrigger
          id={id}
          className="w-full data-[size=default]:h-auto min-h-10 max-sm:min-h-11 whitespace-normal text-left [overflow-wrap:anywhere]"
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([k, name]) => (
            <SelectItem
              key={k}
              value={k}
              className="max-sm:min-h-11 [overflow-wrap:anywhere]"
            >
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

// An empty contract value is different from an explicit zero.
export function Amount({
  id = "renewal-value",
  value,
  currency,
  onChange,
  deal = false,
  error: allocationError,
}: {
  id?: string;
  value: number | null;
  currency: Currency;
  onChange: (n: number | null) => void;
  deal?: boolean;
  error?: string;
}) {
  const [invalid, setInvalid] = useState<string>();
  const [editing, setEditing] = useState(false);
  const error =
    invalid === undefined
      ? undefined
      : /^\d+$/.test(invalid)
        ? "Nilai maksimal 9.007.199.254.740.991."
        : "Masukkan bilangan bulat tanpa tanda minus atau desimal.";
  const label =
    (deal ? PROJECT_LABELS.deal_value : "Nilai Kontrak") +
    " (" +
    (currency === "IDR" ? "Rp" : "USD") +
    ")";
  return (
    <FormField
      id={id}
      label={label}
      required={deal}
      error={error ?? allocationError}
    >
      <Input
        id={id}
        name={id}
        autoComplete="off"
        required={deal}
        inputMode="numeric"
        className="tabular-nums"
        placeholder={deal ? "Masukkan nilai deal" : "Opsional"}
        value={
          invalid ??
          (editing ? value?.toString() : value?.toLocaleString("id-ID")) ??
          ""
        }
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          const raw = e.target.value
            .trim()
            .replace(
              currency === "IDR" ? /^(Rp|IDR)\s*/i : /^(US\$|USD)\s*/i,
              "",
            );
          const digits = raw.replace(/[.,\s]/g, "");
          const valid =
            (!e.target.value.trim() ||
              /^\d+$/.test(raw) ||
              /^\d{1,3}([.,\s]\d{3})+$/.test(raw)) &&
            Number.isSafeInteger(Number(digits));
          e.target.setCustomValidity(
            valid ? "" : "Periksa nilai yang dimasukkan.",
          );
          setInvalid(valid ? undefined : e.target.value);
          if (valid) onChange(digits ? Number(digits) : null);
        }}
      />
    </FormField>
  );
}
