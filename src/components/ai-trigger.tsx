import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { RadarAiMark } from "./radar-ai-mark";

export function AiTrigger({
  compact = false,
  open,
  onOpen,
}: {
  compact?: boolean;
  open: boolean;
  onOpen: (trigger: HTMLButtonElement) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.key.toLowerCase() !== "j" ||
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.shiftKey ||
        document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"]',
        )
      )
        return;
      e.preventDefault();
      trigger.current?.click();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  return (
    <Button
      type="button"
      ref={trigger}
      variant="ghost"
      aria-label="Tanya RADAR AI"
      aria-keyshortcuts="Control+J Meta+J"
      aria-expanded={open}
      aria-controls={open ? "radar-ai" : undefined}
      title={
        /Mac|iPhone|iPad/i.test(navigator.userAgent)
          ? "Tanya RADAR AI (⌘ J)"
          : "Tanya RADAR AI (Ctrl J)"
      }
      className={
        compact
          ? "relative isolate size-[44px] [--orbit-width:18px] text-intelligence hover:text-intelligence has-[>svg]:px-0 aria-expanded:bg-raised"
          : "ai-glow min-w-10 gap-1 @lg/topbar:ml-1 font-semibold text-xs text-foreground hover:text-foreground has-[>svg]:px-1 @lg/topbar:gap-2 @lg/topbar:text-sm @lg/topbar:has-[>svg]:px-4"
      }
      onClick={(e) => {
        if (open)
          document
            .getElementById("radar-ai")
            ?.querySelector("textarea")
            ?.focus();
        else onOpen(e.currentTarget);
      }}
    >
      <span aria-hidden="true" className="ai-orbit-halo">
        <span className="ai-orbit" />
      </span>
      <RadarAiMark
        className={
          compact ? "size-[22px]" : "size-5 text-intelligence @lg/topbar:size-6"
        }
      />
      {!compact && (
        <span className="hidden @[19rem]/topbar:inline">
          <span className="hidden @[22rem]/topbar:inline">Tanya </span>RADAR AI
        </span>
      )}
    </Button>
  );
}
