// Edit langsung di sel tabel (ala Notion). Satu sel: diam → edit → menyimpan.
// - Diam: tombol selebar sel (Enter/F2/klik untuk edit), fokus terlihat.
// - Edit: editor sesuai tipe nilai; Enter atau klik di luar menyimpan, Esc batal.
// - Menyimpan: nilai baru langsung tampil redup dengan indikator. Gagal: nilai
//   kembali ke semula, draf disimpan sampai dicoba lagi atau dibatalkan.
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
import { DateInput } from "@/components/ui/date-input";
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
import { apiErrorToastMessage } from "@/lib/api-error";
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
  /** Nama kolom untuk pembaca layar, mis. "Deal Value". */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const [draft, setDraft] = useState<T>(value);
  const [failure, setFailure] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [touched, setTouched] = useState(false);
  const draftRef = useRef<T>(value);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Satu commit/cancel per sesi edit, walau Enter dan blur jatuh di tick sama.
  const settled = useRef(true);

  if (disabled) {
    return <div className={className}>{renderDisplay(value)}</div>;
  }

  // Kembalikan fokus ke sel ini hanya bila fokus tidak sedang dipakai di
  // tempat lain (mis. user sudah klik sel berikutnya atau mengetik di filter).
  const restoreFocus = () =>
    requestAnimationFrame(() => {
      const active = document.activeElement;
      const button = buttonRef.current;
      if (!button) return;
      if (!active || active === document.body || button.contains(active)) {
        button.focus();
      }
    });

  const start = () => {
    buttonRef.current?.closest("tr")?.removeAttribute("data-saved");
    if (!failure) {
      draftRef.current = value;
      setDraft(value);
    }
    setFailure("");
    settled.current = false;
    setTouched(true);
    setAnnouncement("");
    setMode("editing");
  };

  const cancel = () => {
    if (settled.current) return;
    settled.current = true;
    setMode("idle");
    restoreFocus();
  };

  const commit = async (next?: T) => {
    if (settled.current) return;
    const target = next === undefined ? draftRef.current : next;
    if (same(target, value)) {
      cancel();
      return;
    }
    settled.current = true;
    draftRef.current = target;
    setDraft(target);
    setMode("saving");
    setAnnouncement(`Menyimpan ${label}…`);
    restoreFocus();
    try {
      await onSave(target);
    } catch (error) {
      setFailure(apiErrorToastMessage(error));
      setAnnouncement("");
      setMode("idle");
      restoreFocus();
      return;
    }
    buttonRef.current?.closest("tr")?.setAttribute("data-saved", "");
    setAnnouncement(`${label} tersimpan.`);
    setMode("idle");
    restoreFocus();
  };

  // Live region tetap di posisi yang sama di semua mode supaya pengumuman
  // "Menyimpan" / "tersimpan" terbaca pembaca layar. Pakai fixed, bukan
  // sr-only (absolute): di sel tabel yang tidak sticky, elemen absolute
  // menempel ke luar container scroll dan melebarkan halaman. Baru dipasang saat
  // sel mulai diedit (sebelum ada yang diumumkan): ratusan elemen fixed di tabel
  // membuat setiap perubahan halaman berat digambar.
  const status = touched && (
    <span
      role="status"
      className="pointer-events-none fixed top-0 left-0 size-px overflow-hidden whitespace-nowrap [clip-path:inset(50%)]"
    >
      {announcement}
    </span>
  );

  if (mode === "editing") {
    return (
      <>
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
        {status}
      </>
    );
  }

  const saving = mode === "saving";
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-disabled={saving || undefined}
        aria-busy={saving || undefined}
        title={saving ? undefined : `Klik untuk mengubah ${label}`}
        onClick={saving ? undefined : start}
        onKeyDown={(event) => {
          if (!saving && event.key === "F2") {
            event.preventDefault();
            start();
          }
        }}
        className={cn(
          "relative -mx-1.5 block w-[calc(100%+0.75rem)] min-w-0 rounded-md px-1.5 py-1 text-left outline-none transition-colors duration-150 ease-enterprise focus-visible:ring-2 focus-visible:ring-ring",
          saving ? "cursor-progress" : "cursor-text hover:bg-muted/70",
          className,
        )}
      >
        <span className="sr-only">Ubah {label}: </span>
        {saving ? (
          <span className="flex min-w-0 items-center gap-1.5 opacity-60">
            <span className="min-w-0">{renderDisplay(draft)}</span>
            <Loader2
              className="size-3.5 shrink-0 motion-safe:animate-spin"
              aria-hidden="true"
            />
          </span>
        ) : (
          renderDisplay(value)
        )}
      </button>
      {failure && (
        <div className="whitespace-normal text-xs">
          <p role="alert" className="text-destructive">
            {failure}
          </p>
          <button type="button" className="underline" onClick={start}>
            Tinjau draf
          </button>
        </div>
      )}
      {status}
    </>
  );
}

/** Esc batal, Enter simpan (Shift+Enter baris baru untuk teks panjang). */
function keyHandler<T>(
  props: EditorProps<T>,
  multiline: boolean,
  current: () => T,
) {
  return (event: KeyboardEvent) => {
    // Jangan simpan saat Enter dipakai memilih kata di IME.
    if (event.nativeEvent.isComposing) return;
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
  type = "date",
  ...props
}: EditorProps<string | null> & {
  nullable?: boolean;
  max?: string;
  /** `month` untuk nilai `YYYY-MM` (mis. target close). */
  type?: "date" | "month";
}) {
  const current = () => props.value;
  if (type === "date")
    return (
      <DateInput
        autoFocus
        required={!nullable}
        aria-label={props.label}
        className="h-8 text-sm"
        max={max}
        value={props.value ?? ""}
        onValueChange={(next) =>
          props.onChange(next === "" && nullable ? null : next || props.value)
        }
        onKeyDown={keyHandler(props, false, current)}
        onExit={() => props.onCommit()}
      />
    );
  return (
    <Input
      autoFocus
      type={type}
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

export function MoneyEditor({
  autoFocus = true,
  commitOnBlur = true,
  className,
  ...props
}: EditorProps<MoneyValue> & {
  autoFocus?: boolean;
  /** false: keluar fokus tidak menyimpan (dipakai di form, simpan lewat tombol). */
  commitOnBlur?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  // MoneyInput tidak menerima autoFocus: fokuskan input angka saat editor dibuka.
  useEffect(() => {
    if (autoFocus) {
      containerRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [autoFocus]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: wadah hanya menangkap Esc/Enter dan fokus keluar dari dua kontrol di dalamnya.
    <div
      ref={containerRef}
      // Lebar minimum supaya angka dan pilihan mata uang tidak terpotong
      // di kolom tabel yang sempit.
      className={cn(
        "flex min-w-64 items-center gap-1.5 [&_input]:min-w-32 [&_input]:flex-1",
        className,
      )}
      onBlur={commitOnBlur ? blurCommit(props) : undefined}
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
        aria-label="Mata Uang"
        className="h-8"
      >
        {/* Safari tidak memfokuskan tombol saat diklik: tahan fokus di editor
            supaya ganti mata uang tidak dianggap keluar (dan langsung disimpan). */}
        <ToggleGroupItem
          value="IDR"
          onMouseDown={(event) => event.preventDefault()}
        >
          Rp
        </ToggleGroupItem>
        <ToggleGroupItem
          value="USD"
          onMouseDown={(event) => event.preventDefault()}
        >
          US$
        </ToggleGroupItem>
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
