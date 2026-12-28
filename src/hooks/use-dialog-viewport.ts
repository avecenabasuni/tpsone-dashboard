import { useEffect, useState } from "react";

// Pin the form to the visible viewport when a software keyboard pans or
// resizes it. Scroll only the body so the title and actions stay in place.
export function useDialogViewport(open: boolean) {
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open || !dialog) return;
    const viewport = window.visualViewport;
    let frame = 0;
    const reveal = () => {
      const field = document.activeElement;
      if (!(field instanceof HTMLElement) || !dialog.contains(field)) return;
      const form = field.closest("form");
      if (!form || form.scrollHeight <= form.clientHeight) return;
      const bounds = form.getBoundingClientRect();
      const rect = field.getBoundingClientRect();
      const label =
        field.id &&
        form.querySelector('label[for="' + CSS.escape(field.id) + '"]');
      const error = field.parentElement?.querySelector('[role="alert"]');
      const errorBottom = error?.getBoundingClientRect().bottom;
      const bottom =
        errorBottom && errorBottom - rect.top < bounds.height - 16
          ? errorBottom
          : rect.bottom;
      const top = label
        ? Math.min(rect.top, label.getBoundingClientRect().top)
        : rect.top;
      if (bottom > bounds.bottom - 8)
        form.scrollTop += bottom - bounds.bottom + 8;
      else if (top < bounds.top + 8) form.scrollTop += top - bounds.top - 8;
    };
    const update = () => {
      const height = viewport?.height ?? window.innerHeight;
      if (!dialog.hasAttribute("data-confirm")) {
        dialog.style.setProperty(
          "--form-top",
          dialog.getBoundingClientRect().top + "px",
        );
      }
      dialog.style.setProperty("--visible-height", height + "px");
      dialog.style.setProperty(
        "--visible-top",
        (viewport?.offsetTop ?? 0) + "px",
      );
      dialog.toggleAttribute("data-short", height < 540);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reveal);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(dialog);
    dialog.addEventListener("focusin", update);
    dialog.addEventListener("input", update);
    const errors = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (
            node instanceof HTMLElement &&
            node.matches('form [role="alert"]')
          ) {
            node.scrollIntoView({ block: "nearest" });
            update();
            return;
          }
        }
      }
    });
    errors.observe(dialog, { childList: true, subtree: true });
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      errors.disconnect();
      cancelAnimationFrame(frame);
      dialog.removeEventListener("focusin", update);
      dialog.removeEventListener("input", update);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [open, dialog]);
  return setDialog;
}
