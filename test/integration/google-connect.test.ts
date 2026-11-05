import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { GOOGLE_WORKSPACE_SCOPES } from "../../shared/google";
import { createAuth } from "../../worker/auth";
import { getDb } from "../../worker/db/client";
import { getGoogleAccessToken } from "../../worker/google/token";
import { createTestActor } from "../helpers/create-test-actor";
import { seedGoogleAccount } from "../helpers/google-account";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

// Origin sama dengan `BETTER_AUTH_URL` di `vitest.config.ts`.
const ORIGIN = "http://localhost:5173";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

describe("alur connect Google Workspace (Task 9.1)", () => {
  it("link-social menghasilkan URL consent dengan kedua scope Workspace", async () => {
    const t = await createTestActor();
    const response = await exports.default.fetch(
      `${ORIGIN}/api/auth/link-social`,
      {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: t.cookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          provider: "google",
          scopes: [...GOOGLE_WORKSPACE_SCOPES],
          additionalParams: { access_type: "offline", prompt: "consent" },
          callbackURL: "/profile",
          errorCallbackURL: "/profile",
        }),
      },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { url?: string };
    const url = new URL(body.url ?? "");
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    const scopes = (url.searchParams.get("scope") ?? "").split(" ");
    expect(new Set(scopes).size).toBe(scopes.length);
    expect(scopes).toEqual(
      expect.arrayContaining([
        "openid",
        "email",
        "profile",
        ...GOOGLE_WORKSPACE_SCOPES,
      ]),
    );
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("include_granted_scopes")).toBe("true");
    expect(url.searchParams.get("hd")).toBe("berca.co.id");
  });

  it("allowDifferentEmails tidak diaktifkan", () => {
    const auth = createAuth(env);
    expect(auth.options.account?.accountLinking?.allowDifferentEmails).not.toBe(
      true,
    );
  });
});

describe("token Google tidak keluar ke browser (review Task 9-11)", () => {
  it("endpoint HTTP get-access-token dan refresh-token Better Auth ditutup (404)", async () => {
    const t = await createTestActor();
    const accountId = await seedGoogleAccount(t.actor.userId);
    const spy = vi.spyOn(globalThis, "fetch");
    for (const path of ["get-access-token", "refresh-token"]) {
      const response = await exports.default.fetch(
        `${ORIGIN}/api/auth/${path}`,
        {
          method: "POST",
          headers: {
            origin: ORIGIN,
            cookie: t.cookie,
            "content-type": "application/json",
          },
          body: JSON.stringify({ accountId }),
        },
      );
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("ya29.valid");
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("server tetap bisa mengambil token lewat auth.api.getAccessToken", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId);
    const result = await getGoogleAccessToken(env, getDb(env), t.actor.userId);
    expect(result).toEqual({ ok: true, accessToken: "ya29.valid" });
  });
});
