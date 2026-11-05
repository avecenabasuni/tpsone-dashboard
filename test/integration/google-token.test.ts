import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CALENDAR_READONLY_SCOPE,
  GMAIL_READONLY_SCOPE,
} from "../../shared/google";
import { getDb } from "../../worker/db/client";
import {
  deriveGoogleStatus,
  getGoogleAccessToken,
} from "../../worker/google/token";
import { createTestActor } from "../helpers/create-test-actor";
import {
  FULL_SCOPE,
  LOGIN_SCOPE,
  readRefreshToken,
  seedGoogleAccount,
} from "../helpers/google-account";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);
afterEach(() => vi.restoreAllMocks());

describe("getGoogleAccessToken", () => {
  it("(a) scope login saja → google_not_connected tanpa fetch", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId, { scope: LOGIN_SCOPE });
    const spy = vi.spyOn(globalThis, "fetch");
    const result = await getGoogleAccessToken(env, getDb(env), t.actor.userId);
    expect(result).toEqual({ ok: false, code: "google_not_connected" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("(b) scope lengkap dan token belum expired → access token tanpa fetch", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId);
    const spy = vi.spyOn(globalThis, "fetch");
    const result = await getGoogleAccessToken(env, getDb(env), t.actor.userId);
    expect(result).toEqual({ ok: true, accessToken: "ya29.valid" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("(c) refresh invalid_grant → reconnect, refresh_token dikosongkan, panggilan kedua tanpa fetch", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId, { expiresAt: Date.now() - 60_000 });
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        expect(url).toBe("https://oauth2.googleapis.com/token");
        return new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      });

    const first = await getGoogleAccessToken(env, getDb(env), t.actor.userId);
    expect(first).toEqual({ ok: false, code: "google_reconnect_required" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await readRefreshToken(t.actor.userId)).toBeNull();

    spy.mockClear();
    const second = await getGoogleAccessToken(env, getDb(env), t.actor.userId);
    expect(second).toEqual({ ok: false, code: "google_reconnect_required" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("tanpa baris account → google_not_connected", async () => {
    const t = await createTestActor();
    const result = await getGoogleAccessToken(env, getDb(env), t.actor.userId);
    expect(result).toEqual({ ok: false, code: "google_not_connected" });
  });
});

describe("deriveGoogleStatus", () => {
  it("(d) ketiga status, scope dipisah koma maupun spasi", () => {
    expect(deriveGoogleStatus(null)).toBe("not_connected");
    expect(deriveGoogleStatus({ scope: null, refreshToken: "r" })).toBe(
      "not_connected",
    );
    expect(deriveGoogleStatus({ scope: LOGIN_SCOPE, refreshToken: "r" })).toBe(
      "not_connected",
    );
    // Hanya satu scope Workspace.
    expect(
      deriveGoogleStatus({ scope: GMAIL_READONLY_SCOPE, refreshToken: "r" }),
    ).toBe("not_connected");
    expect(deriveGoogleStatus({ scope: FULL_SCOPE, refreshToken: null })).toBe(
      "reconnect_required",
    );
    expect(deriveGoogleStatus({ scope: FULL_SCOPE, refreshToken: "r" })).toBe(
      "connected",
    );
    const spaced = `openid email ${GMAIL_READONLY_SCOPE} ${CALENDAR_READONLY_SCOPE}`;
    expect(deriveGoogleStatus({ scope: spaced, refreshToken: "r" })).toBe(
      "connected",
    );
  });
});
