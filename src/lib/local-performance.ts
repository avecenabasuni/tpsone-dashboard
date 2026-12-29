import type { RegisteredRouter } from "@tanstack/react-router";
import { type Metric, onCLS, onINP, onLCP } from "web-vitals";

// Log only numeric samples and metric IDs. Entries can include DOM content.
function report({ id, name, value, rating }: Metric) {
  console.info("[RADAR]", { id, name, value, rating });
}

export function observePerformance(router: RegisteredRouter) {
  // web-vitals keys each metric's internal state by options object identity.
  onLCP(report, { reportAllChanges: true });
  onINP(report, { reportAllChanges: true });
  onCLS(report, { reportAllChanges: true });

  // Time route rendering separately from document metrics and API completion.
  let navigation: { path: string; start: number } | undefined;
  router.subscribe(
    "onBeforeNavigate",
    ({ fromLocation, toLocation, pathChanged }) => {
      navigation =
        fromLocation && pathChanged && !document.hidden
          ? { path: toLocation.pathname, start: performance.now() }
          : undefined;
    },
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) navigation = undefined;
  });
  router.subscribe("onRendered", ({ toLocation }) => {
    if (!navigation || navigation.path !== toLocation.pathname) return;
    const duration = performance.now() - navigation.start;
    navigation = undefined;
    console.info("[RADAR]", { name: "route-render", ms: Math.round(duration) });
  });
}
