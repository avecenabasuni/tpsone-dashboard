import type { FileRoutesByFullPath } from "@/routeTree.gen";

// Hanya halaman aplikasi yang melewati guard _authed. Jangan arahkan callback
// ke /login, API, atau URL yang dinormalisasi browser menjadi alamat lain.
const pages = new Set<string>([
  "/about",
  "/activities",
  "/api-providers",
  "/certifications",
  "/changelog",
  "/dashboard",
  "/funnel",
  "/renewals",
  "/google-import",
  "/hoshin",
  "/me",
  "/profile",
  "/settings",
  "/settings/tenants",
  "/suggestions",
  "/team",
] satisfies (keyof FileRoutesByFullPath)[]);

export function loginDestination(value?: string): string {
  if (!value || /[^ -~]|\\/.test(value)) return "/dashboard";
  const path = value.split(/[?#]/, 1)[0]?.replace(/\/$/, "");
  if (
    !path ||
    (!pages.has(path) && !/^\/settings\/tenants\/[\w-]+$/.test(path))
  ) {
    return "/dashboard";
  }
  return value;
}

export function loginCallbacks(returnTo?: string) {
  const callbackURL = loginDestination(returnTo);
  return {
    callbackURL,
    errorCallbackURL: `/login?returnTo=${encodeURIComponent(callbackURL)}`,
  };
}
