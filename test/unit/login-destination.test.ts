import { describe, expect, it } from "vitest";
import {
  loginCallbacks,
  loginDestination,
} from "../../src/lib/login-destination";

describe("tujuan sesudah login", () => {
  it.each([
    "/funnel?project=demo-123&q=PT%20Contoh&stage=won#detail",
    "/settings/tenants/demo-team-2",
    "/settings?tab=profile",
    "/activities/",
    "/renewals",
  ])("mempertahankan %s saat sukses dan saat mencoba lagi", (path) => {
    const { callbackURL, errorCallbackURL } = loginCallbacks(path);
    expect(callbackURL).toBe(path);
    const retry = new URL(
      `${errorCallbackURL}&error=inactive`,
      "https://example.invalid",
    );
    expect(retry.pathname).toBe("/login");
    expect(retry.searchParams.get("returnTo")).toBe(path);
    expect(retry.searchParams.get("error")).toBe("inactive");
  });

  it.each([
    undefined,
    "",
    "/",
    "/login?returnTo=/funnel",
    "/api/auth/sign-out",
    "/not-a-route",
    "https://example.invalid",
    "//example.invalid",
    "/\\example.invalid",
    "/funnel\n/path",
    "/funnel?x=\r\nLocation: https://example.invalid",
    "/%2fexample.invalid",
    "/funnel/../api/me",
    "/settings/tenants/%2e%2e",
    "/settings/tenants/foo%2fbar",
  ])("memilih Dashboard untuk %j", (input) => {
    expect(loginDestination(input)).toBe("/dashboard");
  });
});
