import { CornerDownLeft, WandSparkles } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Tanya atau perintahkan RADAR AI…",
  "Ringkas pipeline minggu ini",
  "Deal mana yang macet lebih dari 14 hari?",
  "Catat aktivitas telepon untuk deal terbaru",
  "Buat deal baru untuk calon pelanggan",
];
const ROTATE_MS = 5000;
/** Sama dengan batas input di panel AI (chat-panel.tsx). */
const MAX_PROMPT_LENGTH = 4000;

const isMac =
  typeof navigator !== "undefined" &&
  /mac|iphone|ipad/i.test(navigator.userAgent);
const SHORTCUT_LABEL = isMac ? "⌘J" : "Ctrl J";

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Command bar Agentic AI di tengah topbar. Enter mengirim teks lewat `onAsk`;
 * Enter kosong atau klik ikon memanggil `onAsk("")` (hanya membuka panel).
 * Ctrl/Cmd+J memfokuskan bar. Di layar sempit (<sm) hanya tombol ikon.
 */
export function AiCommandBar({ onAsk }: { onAsk: (prompt: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const [hint, setHint] = useState(0);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "j") return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Saran berganti pelan hanya saat bar kosong, tidak fokus, dan pengguna
  // tidak memilih "kurangi gerakan".
  const rotating = value === "" && !focused;
  useEffect(() => {
    if (!rotating || prefersReducedMotion()) return;
    const timer = window.setInterval(
      () => setHint((current) => (current + 1) % SUGGESTIONS.length),
      ROTATE_MS,
    );
    return () => window.clearInterval(timer);
  }, [rotating]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const prompt = value.trim();
    onAsk(prompt);
    setValue("");
    inputRef.current?.blur();
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Buka RADAR AI"
            className="sm:hidden"
            onClick={() => onAsk("")}
          >
            <WandSparkles />
          </Button>
        </TooltipTrigger>
        <TooltipContent>RADAR AI</TooltipContent>
      </Tooltip>
      <search className="ai-glow hidden min-w-0 flex-1 sm:block lg:mx-2 lg:max-w-2xl">
        <span aria-hidden="true" className="ai-glow-ring" />
        <span aria-hidden="true" className="ai-glow-halo" />
        <form
          onSubmit={submit}
          className="ai-glow-field flex h-10 items-center gap-1 rounded-full pr-1.5 pl-1"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                aria-label="Buka RADAR AI"
                className="size-8"
                onClick={() => onAsk("")}
              >
                <WandSparkles />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Buka panel RADAR AI</TooltipContent>
          </Tooltip>
          <input
            ref={inputRef}
            type="text"
            value={value}
            maxLength={MAX_PROMPT_LENGTH}
            autoComplete="off"
            spellCheck={false}
            aria-label="Tanya atau perintahkan RADAR AI"
            aria-keyshortcuts="Control+J Meta+J"
            placeholder={SUGGESTIONS[hint]}
            onChange={(event) => setValue(event.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
          />
          {value.trim() ? (
            <span
              className="hidden shrink-0 items-center gap-1 text-muted-foreground text-xs md:inline-flex"
              aria-hidden="true"
            >
              <CornerDownLeft className="size-3.5" />
              Kirim
            </span>
          ) : (
            <kbd
              className={cn(
                "hidden shrink-0 rounded-full bg-raised px-2 py-0.5 font-medium font-sans text-[11px] text-muted-foreground md:inline",
                focused && "opacity-0",
              )}
            >
              {SHORTCUT_LABEL}
            </kbd>
          )}
        </form>
      </search>
    </>
  );
}
