// Edit langsung di sel tabel (ala Notion). Satu sel: diam → edit → menyimpan.
// - Diam: tombol selebar sel (Enter/F2/klik untuk edit), fokus terlihat.
// - Edit: editor sesuai tipe nilai; Enter atau klik di luar menyimpan, Esc batal.
// - Menyimpan: nilai baru langsung tampil redup dengan indikator. Gagal: nilai
//   kembali ke semula dan alasannya tampil di toast.
// Validasi dan izin tetap di server (PATCH yang sama dengan form).
import type { DealCurrency } from "@shared/schemas/project";
import { Loader2 } from "lucide-react";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toastApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { MoneyInput } from "./money-input";

export type EditorProps<T> = {
  value: T;
  onChange: (value: T) => void;
  /** Simpan; tanpa argumen memakai nilai terakhir `onChange`. */
  onCommit: (value?: T) => void;
  onCancel: () => void;
  label: string;
};

type Mode = "idle" | "editing" | "saving";

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function EditableCell<T>({
  value,
  renderDisplay,
  renderEditor,
  onSave,
  label,
  disabled = false,
  className,
}: {
  value: T;
  renderDisplay: (value: T) => ReactNode;
  renderEditor: (props: EditorProps<T>) => ReactNode;
  /** Menyimpan nilai baru ke server. Dilempar = gagal (nilai kembali). */
  onSave: (value: T) => Promise<unknown>;
  /** Nama kolom untuk pembaca layar, mis. "Deal value". */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const [draft, setDraft] = useState<T>(value);
  const draftRef = useRef<T>(value);
  const buttonRef = useRef<HTMLButtonElement>(null);

  if (disabled) {
    return <div className={className}>{renderDisplay(value)}</div>;
  }

  const focusButton = () =>
    requestAnimationFrame(() => buttonRef.current?.focus());

  const start = () => {
    draftRef.current = value;
    setDraft(value);
    setMode("editing");
  };

  const cancel = () => {
    setMode("idle");
    focusButton();
  };

  const commit = async (next?: T) => {
    const target = next === undefined ? draftRef.current : next;
    if (same(target, value)) {
      cancel();
      return;
    }
    draftRef.current = target;
    setDraft(target);
    setMode("saving");
    try {
      await onSave(target);
    } catch (error) {
      toastApiError(error);
    }
    setMode("idle");
    focusButton();
  };

  if (mode === "editing") {
    return (
      <div className={cn("min-w-0", className)}>
        {renderEditor({
          value: draft,
          onChange: (next) => {
            draftRef.current = next;
            setDraft(next);
          },
          onCommit: (next) => void commit(next),
          onCancel: cancel,
          label,
        })}
      </div>
    );
  }

  if (mode === "saving") {
    return (
      <div
        aria-busy="true"
        className={cn(
          "flex min-w-0 items-center gap-1.5 opacity-60",
          className,
        )}
      >
        <span className="min-w-0">{renderDisplay(draft)}</span>
        <Loader2
          className="size-3.5 shrink-0 animate-spin"
          aria-label="Menyimpan"
        />
      </div>
    );
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={`Ubah ${label}`}
      title={`Klik untuk mengubah ${label}`}
      onClick={start}
      onKeyDown={(event) => {
        if (event.key === "F2") {
          event.preventDefault();
          start();
        }
      }}
      className={cn(
        "-mx-1.5 block w-[calc(100%+0.75rem)] min-w-0 cursor-text rounded-md px-1.5 py-1 text-left outline-none transition-colors duration-150 ease-enterprise hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {renderDisplay(value)}
    </button>
  );
}

/** Esc batal, Enter simpan (Shift+Enter baris baru untuk teks panjang). */
function keyHandler<T>(
  props: EditorProps<T>,
  multiline: boolean,
  current: () => T,
) {
  return (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onCancel();
    } else if (event.key === "Enter" && !(multiline && event.shiftKey)) {
      event.preventDefault();
      props.onCommit(current());
    }
  };
}

/** Simpan saat fokus keluar dari editor (bukan pindah antar elemen di dalamnya). */
function blurCommit<T>(props: EditorProps<T>) {
  return (event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    props.onCommit();
  };
}

export function TextEditor({
  multiline = false,
  maxLength,
  nullable = false,
  ...props
}: EditorProps<string | null> & {
  multiline?: boolean;
  maxLength?: number;
  /** Teks kosong disimpan sebagai null. */
  nullable?: boolean;
}) {
  const text = props.value ?? "";
  const normalize = (next: string) =>
    nullable && next.trim() === "" ? null : next;
  const shared = {
    autoFocus: true,
    "aria-label": props.label,
    maxLength,
    value: text,
    onKeyDown: keyHandler(props, multiline, () => normalize(text)),
    onBlur: () => props.onCommit(normalize(text)),
  };
  return multiline ? (
    <Textarea
      {...shared}
      rows={3}
      className="min-h-20 text-sm"
      onChange={(event) => props.onChange(event.currentTarget.value)}
    />
  ) : (
    <Input
      {...shared}
      className="h-8 text-sm"
      onChange={(event) => props.onChange(event.currentTarget.value)}
    />
  );
}

export function DateEditor({
  nullable = false,
  max,
  ...props
}: EditorProps<string | null> & { nullable?: boolean; max?: string }) {
  const current = () => props.value;
  return (
    <Input
      autoFocus
      type="date"
      aria-label={props.label}
      className="h-8 text-sm"
      max={max}
      value={props.value ?? ""}
      onChange={(event) => {
        const next = event.currentTarget.value;
        props.onChange(next === "" && nullable ? null : next || props.value);
      }}
      onKeyDown={keyHandler(props, false, current)}
      onBlur={() => props.onCommit()}
    />
  );
}

export type SelectOption = { value: string; label: string };

/** Pilihan langsung tersimpan; menutup tanpa memilih = batal. */
export function SelectEditor({
  options,
  ...props
}: EditorProps<string> & { options: SelectOption[] }) {
  const chose = useRef(false);
  return (
    <Select
      defaultOpen
      value={props.value}
      onValueChange={(next) => {
        chose.current = true;
        props.onCommit(next);
      }}
      onOpenChange={(open) => {
        if (!open && !chose.current) props.onCancel();
      }}
    >
      <SelectTrigger className="h-8 w-full text-sm" aria-label={props.label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type MoneyValue = { amount: number; currency: DealCurrency };

export function MoneyEditor(props: EditorProps<MoneyValue>) {
  const containerRef = useRef<HTMLDivElement>(null);
  // MoneyInput tidak menerima autoFocus: fokuskan input angka saat editor dibuka.
  useEffect(() => {
    containerRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: wadah hanya menangkap Esc/Enter dan fokus keluar dari dua kontrol di dalamnya.
    <div
      ref={containerRef}
      className="flex items-center gap-1.5"
      onBlur={blurCommit(props)}
      onKeyDown={keyHandler(props, false, () => props.value)}
    >
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={props.value.currency}
        onValueChange={(next) => {
          if (next === "IDR" || next === "USD") {
            props.onChange({ ...props.value, currency: next });
          }
        }}
        aria-label="Mata uang"
        className="h-8"
      >
        <ToggleGroupItem value="IDR">Rp</ToggleGroupItem>
        <ToggleGroupItem value="USD">US$</ToggleGroupItem>
      </ToggleGroup>
      <MoneyInput
        value={props.value.amount}
        currency={props.value.currency}
        onChange={(amount) =>
          props.onChange({ ...props.value, amount: amount ?? 0 })
        }
        invalid={false}
      />
    </div>
  );
}
