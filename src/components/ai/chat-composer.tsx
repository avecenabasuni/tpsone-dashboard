// Composer panel AI: textarea autosize (field-sizing-content, dibatasi
// max-h), Enter kirim, Shift+Enter baris baru, tombol Hentikan saat streaming.
import { SendHorizontal, ShieldCheck, Square } from "lucide-react";
import type { KeyboardEvent, Ref } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const MAX_INPUT_CHARS = 4000;
const COUNTER_FROM = 3500;

type ChatComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  busy: boolean;
  textareaRef: Ref<HTMLTextAreaElement>;
};

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  textareaRef,
}: ChatComposerProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      onSubmit();
    }
  }

  return (
    <form
      className="space-y-2 border-t p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="flex items-end gap-2 rounded-2xl border border-input bg-raised p-1.5 transition-[border-color,box-shadow] duration-150 ease-enterprise focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 motion-reduce:transition-none">
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Tanya atau minta AI menyiapkan aksi…"
          maxLength={MAX_INPUT_CHARS}
          rows={1}
          className="max-h-40 min-h-9 min-w-0 flex-1 resize-none border-0 bg-transparent px-3 py-2 shadow-none focus-visible:ring-0"
          aria-label="Pesan untuk AI"
        />
        {busy ? (
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="size-9 shrink-0 bg-card"
            aria-label="Hentikan"
            onClick={onStop}
          >
            <Square />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            className="size-9 shrink-0"
            aria-label="Kirim"
            disabled={!value.trim()}
          >
            <SendHorizontal />
          </Button>
        )}
      </div>
      <p className="flex items-center justify-center gap-1.5 px-1 text-center text-[11px] text-muted-foreground leading-4">
        <ShieldCheck className="size-3 shrink-0" aria-hidden="true" />
        AI tidak bisa menghapus data. Perubahan deal selalu minta persetujuan.
        {value.length >= COUNTER_FROM ? (
          <span className="ml-1 tabular-nums">
            {value.length}/{MAX_INPUT_CHARS}
          </span>
        ) : null}
      </p>
    </form>
  );
}
