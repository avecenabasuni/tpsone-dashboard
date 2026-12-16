import { useIsFetching } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

/** Jeda sebelum bar muncul, supaya muatan cepat tidak berkedip. */
const SHOW_DELAY_MS = 200;

/**
 * Bar tipis di tepi atas selama pindah halaman atau memuat data. Dekoratif:
 * status muat untuk pembaca layar sudah ada di skeleton tiap halaman.
 */
export function RouteProgress() {
  const navigating = useRouterState({ select: (s) => s.status === "pending" });
  const fetching = useIsFetching() > 0;
  const busy = navigating || fetching;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!busy) {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [busy]);

  return (
    <div
      aria-hidden="true"
      className="route-progress"
      data-active={visible ? "" : undefined}
    />
  );
}
