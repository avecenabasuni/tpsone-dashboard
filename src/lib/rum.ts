import { datadogRum, type RumEvent } from "@datadog/browser-rum";
import { APP_VERSION } from "@shared/version";

export function cleanRumEvent(event: RumEvent, routes: object, origin: string) {
  let path = "";
  try {
    path = new URL(event.view.url, origin).pathname;
  } catch {
    // Treat malformed URLs as unknown routes.
  }
  const route = Object.hasOwn(routes, path)
    ? path
    : /^\/settings\/tenants\/[^/]+\/?$/.test(path)
      ? "/settings/tenants/:id"
      : "/unknown";
  event.view.url = origin + route;
  event.view.name = route;
  event.view.referrer = "";

  function resourceUrl(value: string) {
    try {
      const url = new URL(value, origin);
      if (url.origin !== origin) return "https://external.invalid/";
      const api = url.pathname.match(/^\/api\/([a-z-]+)(?:\/|$)/);
      if (api) return `${origin}/api/${api[1]}`;
      return (
        origin +
        (url.pathname.startsWith("/assets/") ? url.pathname : "/resource")
      );
    } catch {
      return `${origin}/resource`;
    }
  }

  if (event.type === "resource")
    event.resource.url = resourceUrl(event.resource.url);
  if (event.type === "view" && event.view.performance?.lcp?.resource_url) {
    event.view.performance.lcp.resource_url = resourceUrl(
      event.view.performance.lcp.resource_url,
    );
  }
  if (event.type === "long_task") {
    for (const script of event.long_task.scripts ?? []) {
      if (script.source_url) script.source_url = resourceUrl(script.source_url);
    }
  }
  if (event.type === "error") {
    // Nested causes cannot be edited by beforeSend.
    if (event.error.causes?.length) return false;
    event.error.message = event.error.type || event.error.source;
    if (event.error.resource)
      event.error.resource.url = resourceUrl(event.error.resource.url);
    for (const key of ["stack", "handling_stack"] as const) {
      const stack = event.error[key];
      if (stack)
        event.error[key] = stack
          .split("\n")
          .flatMap((line) => line.match(/\/assets\/[\w.-]+\.js:\d+:\d+/g) ?? [])
          .map((frame) => `    at ${origin}${frame}`)
          .join("\n");
    }
  }
  return true;
}

export function startRum(routes: object) {
  datadogRum.init({
    applicationId: import.meta.env.VITE_DD_RUM_APPLICATION_ID,
    clientToken: import.meta.env.VITE_DD_RUM_CLIENT_TOKEN,
    site: import.meta.env.VITE_DD_SITE || "datadoghq.com",
    service: "radar-web",
    env: import.meta.env.MODE,
    version: APP_VERSION,
    sessionSampleRate: 100,
    sessionReplaySampleRate: 0,
    trackResources: true,
    trackLongTasks: true,
    trackUserInteractions: false,
    trackAnonymousUser: false,
    defaultPrivacyLevel: "mask",
    telemetrySampleRate: 0,
    beforeSend: (event) => cleanRumEvent(event, routes, location.origin),
  });
}
