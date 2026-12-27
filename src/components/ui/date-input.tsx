import { isoDateSchema } from "@shared/schemas/common";
import { CalendarDays } from "lucide-react";
import { type ComponentProps, useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

export function displayDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

export function parseDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match || match[3] === "0000") return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return isoDateSchema.safeParse(iso).success ? iso : null;
}

function validateDate(text: string, min?: string, max?: string) {
  if (!text) return { iso: "", error: "" };
  const iso = parseDate(text);
  if (!iso) return { iso, error: "Gunakan tanggal yang valid (dd/mm/yyyy)." };
  if (min && iso < min)
    return { iso, error: `Tanggal paling awal ${displayDate(min)}.` };
  if (max && iso > max)
    return { iso, error: `Tanggal paling akhir ${displayDate(max)}.` };
  return { iso, error: "" };
}

type DateInputProps = Omit<
  ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
> & {
  value: string;
  onValueChange: (value: string) => void;
  min?: string;
  max?: string;
  onExit?: () => void;
};

export function DateInput({
  value,
  onValueChange,
  min,
  max,
  onBlur,
  onKeyDown,
  onExit,
  ref,
  disabled,
  ...props
}: DateInputProps) {
  const [draft, setDraft] = useState(() => displayDate(value));
  const [touched, setTouched] = useState(false);
  const errorId = useId();
  const textRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  useEffect(() => setDraft(displayDate(value)), [value]);
  const { error } = validateDate(draft, min, max);
  useEffect(() => {
    textRef.current?.setCustomValidity(error);
  }, [error]);

  function leaveField(next: Node | null) {
    if (wrapperRef.current?.contains(next)) return;
    setTouched(true);
    if (!error && (!props.required || draft)) onExit?.();
  }

  return (
    <div ref={wrapperRef} className="relative min-w-0">
      <Input
        {...props}
        ref={(element) => {
          textRef.current = element;
          if (typeof ref === "function") ref(element);
          else if (ref) ref.current = element;
        }}
        disabled={disabled}
        aria-invalid={
          (touched && !!error) || props["aria-invalid"] || undefined
        }
        aria-describedby={
          [props["aria-describedby"], touched && error ? errorId : null]
            .filter(Boolean)
            .join(" ") || undefined
        }
        value={draft}
        placeholder="dd/mm/yyyy"
        inputMode="numeric"
        className={`${props.className ?? ""} pr-10`}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          const next = /^\d{8}$/.test(raw)
            ? `${raw.slice(0, 2)}/${raw.slice(2, 4)}/${raw.slice(4)}`
            : raw;
          setDraft(next);
          const result = validateDate(next, min, max);
          event.currentTarget.setCustomValidity(result.error);
          if (result.iso !== null && !result.error) onValueChange(result.iso);
        }}
        onInvalid={(event) => {
          setTouched(true);
          props.onInvalid?.(event);
        }}
        onKeyDown={(event) => {
          if (!event.currentTarget.validity.valid && event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            setTouched(true);
            return;
          }
          onKeyDown?.(event);
        }}
        onBlur={(event) => {
          onBlur?.(event);
          leaveField(event.relatedTarget);
        }}
      />
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        min={min}
        max={max}
        value={value}
        className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
        onBlur={(event) => leaveField(event.relatedTarget)}
        onChange={(event) => {
          onValueChange(event.currentTarget.value);
          setDraft(displayDate(event.currentTarget.value));
        }}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label="Pilih tanggal"
        onBlur={(event) => leaveField(event.relatedTarget)}
        className="absolute right-1 top-0 flex h-10 max-h-full w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
        onClick={() => {
          const picker = pickerRef.current;
          if (!picker) return;
          if (typeof picker.showPicker === "function") {
            try {
              picker.showPicker();
              return;
            } catch {
              /* Fall back to the native control. */
            }
          }
          picker.focus();
          picker.click();
        }}
      >
        <CalendarDays aria-hidden="true" className="size-4" />
      </button>
      {touched && error && (
        <p id={errorId} role="status" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
