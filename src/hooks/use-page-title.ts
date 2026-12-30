import { useEffect } from "react";

export function usePageTitle(label: string | undefined) {
  useEffect(() => {
    if (!label) return;
    document.title = `RADAR ${label}`;
    return () => {
      document.title = "RADAR";
    };
  }, [label]);
}
