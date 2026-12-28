import { createContext, type RefObject, useContext, useRef } from "react";

type ReturnTarget = { element: HTMLElement | null; path: string };

// A sequence of replacement dialogs can share the original page control.
export const OverlayReturnTarget =
  createContext<RefObject<ReturnTarget | null> | null>(null);

export function focusDestination() {
  const target =
    document.querySelector<HTMLElement>("main h1") ??
    document.querySelector("main");
  if (!target) return;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

// Controlled Radix roots often have no Trigger, especially for keyboard shortcuts.
export function useOverlayFocus() {
  const local = useRef<ReturnTarget | null>(null);
  const opener = useContext(OverlayReturnTarget) ?? local;
  return {
    onOpenAutoFocus() {
      const active = document.activeElement;
      const element =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
      if (
        !opener.current ||
        (element && !element.closest('[role="dialog"], [role="alertdialog"]'))
      ) {
        opener.current = { path: location.pathname, element };
      }
    },
    onCloseAutoFocus(event: Event) {
      event.preventDefault();
      // An incoming scope owns focus if another panel replaced this one.
      const next = document.querySelector<HTMLElement>(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
      );
      const target = opener.current?.element ?? null;
      if (next && !next.contains(target)) return;
      const path = opener.current?.path;
      opener.current = null;
      // A history navigation can restore a specific row before Radix finishes
      // unmounting the outgoing dialog. Keep that destination's focus.
      if (path !== location.pathname && document.activeElement?.closest("main"))
        return;
      if (path === location.pathname && target?.isConnected) {
        target.focus({ preventScroll: true });
        if (document.activeElement === target) return;
      }
      focusDestination();
    },
  };
}
