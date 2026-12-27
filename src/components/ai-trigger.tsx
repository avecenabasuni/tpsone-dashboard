import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { RadarAiMark } from "./radar-ai-mark";

export function AiTrigger({
  open,
  onOpen,
}: {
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
      className="ai-glow gap-1 @lg/topbar:ml-1 font-semibold text-xs text-foreground hover:text-foreground has-[>svg]:px-1 @lg/topbar:gap-2 @lg/topbar:text-sm @lg/topbar:has-[>svg]:px-4"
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
      <span aria-hidden="true" className="ai-orbit" />
      <RadarAiMark className="size-5 text-foreground @lg/topbar:size-6" />
      <span>
        <span className="hidden @[352px]/topbar:inline">Tanya </span>RADAR AI
      </span>
    </Button>
  );
}
