import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

/** Jeda sebelum bar muncul, supaya muatan cepat tidak berkedip. */
const SHOW_DELAY_MS = 200;

/**
 * Hanya untuk navigasi. Permintaan data punya indikator lokal.
 */
export function RouteProgress() {
  const busy = useRouterState({
    select: (s) =>
      s.status === "pending" &&
      s.location.pathname !== s.resolvedLocation?.pathname,
  });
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
    <>
      <span className="sr-only" role="status">
        {busy && visible ? "Memuat halaman…" : ""}
      </span>
      <div
        aria-hidden="true"
        className="route-progress"
        data-active={busy && visible ? "" : undefined}
      />
    </>
  );
}
