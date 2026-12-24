import type { KpiPersonRef } from "@shared/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const NONE = "none";

/** Akun anggota tim untuk satu PIC. Kosong berarti belum dihubungkan. */
export function PicSelect({
  id,
  label,
  value,
  people,
  disabled,
  onChange,
}: {
  id?: string;
  /** Nama kontrol bila tidak punya `<label>` sendiri. */
  label?: string;
  value: string | null;
  people: readonly KpiPersonRef[];
  disabled?: boolean;
  onChange: (value: string | null) => void;
}) {
  return (
    <Select
      value={value ?? NONE}
      disabled={disabled}
      onValueChange={(next) => onChange(next === NONE ? null : next)}
    >
      <SelectTrigger id={id} aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Belum dihubungkan</SelectItem>
        {people.map((person) => (
          <SelectItem key={person.id} value={person.id}>
            {person.full_name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Nama PIC di rencana, masing-masing dengan pilihan akunnya. */
export function PicMapping({
  names,
  links,
  people,
  onChange,
}: {
  names: readonly { name: string; count: number }[];
  links: ReadonlyMap<string, string | null>;
  people: readonly KpiPersonRef[];
  onChange: (name: string, id: string | null) => void;
}) {
  return (
    <ul className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {names.map(({ name, count }) => (
        <li key={name} className="flex min-w-0 flex-col gap-1.5">
          <span className="truncate text-sm">
            {name}{" "}
            <span className="text-muted-foreground text-xs">{count} KPI</span>
          </span>
          <PicSelect
            label={`Akun untuk ${name}`}
            value={links.get(name) ?? null}
            people={people}
            onChange={(id) => onChange(name, id)}
          />
        </li>
      ))}
    </ul>
  );
}
