import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

// Origin ini sama dengan `BETTER_AUTH_URL` di `vitest.config.ts`. Dipakai
// sebagai URL request dan header Origin, jadi lolos `csrf()` Hono dan
// `trustedOrigins` Better Auth.
const ORIGIN = "http://localhost:5173";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function startGoogleSignIn(): Promise<URL> {
  const response = await exports.default.fetch(
    `${ORIGIN}/api/auth/sign-in/social`,
    {
      method: "POST",
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
      },
      body: JSON.stringify({ provider: "google" }),
    },
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as { url?: string };
  expect(typeof body.url).toBe("string");
  return new URL(body.url ?? "");
}

describe("scope login Google (Requirement 1.2, Task 3.9)", () => {
  it("URL login memakai scope openid, email, profile tanpa duplikasi", async () => {
    const url = await startGoogleSignIn();

    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    const scope = url.searchParams.get("scope") ?? "";
    const scopes = scope.split(" ");
    expect(new Set(scopes).size).toBe(scopes.length);
    expect(scopes).toEqual(["openid", "email", "profile"]);
  });

  it("hanya meminta scope login, tanpa scope Gmail atau Calendar", async () => {
    const url = await startGoogleSignIn();
    const scopes = (url.searchParams.get("scope") ?? "").split(" ");
    for (const scope of scopes) {
      expect(scope).not.toContain("gmail");
      expect(scope).not.toContain("calendar");
    }
  });

  it("tetap membawa hint hd berca.co.id", async () => {
    const url = await startGoogleSignIn();
    expect(url.searchParams.get("hd")).toBe("berca.co.id");
  });
});
