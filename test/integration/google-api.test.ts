import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { GoogleStatus } from "../../shared/google";
import events from "../fixtures/google/events.json";
import metadata from "../fixtures/google/message-metadata.json";
import list from "../fixtures/google/messages-list.json";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  LOGIN_SCOPE,
  readRefreshToken,
  seedGoogleAccount,
} from "../helpers/google-account";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);
afterEach(() => vi.restoreAllMocks());

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Mock fetch: Gmail list, Gmail metadata, dan Calendar events. */
function mockGoogle(overrides: { gmailStatus?: number } = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "gmail.googleapis.com") {
      if (overrides.gmailStatus && overrides.gmailStatus !== 200) {
        return json({}, overrides.gmailStatus);
      }
      if (url.pathname.endsWith("/messages")) return json(list);
      const id = url.pathname.split("/").pop();
      return json({ ...metadata, id, threadId: `t-${id}` });
    }
    if (url.host === "www.googleapis.com") {
      return json({
        items: Array.from({ length: 5 }, (_, i) => ({
          ...events.items[0],
          id: `e${i}`,
        })),
      });
    }
    throw new Error(`fetch tak terduga: ${url.href}`);
  });
}

type StatusBody = { status: GoogleStatus };

describe("GET /api/google/status", () => {
  it("not_connected tanpa baris account, atau hanya scope login", async () => {
    const t = await createTestActor();
    let res = await api("GET", "/google/status", { cookie: t.cookie });
    expect(await readJson<StatusBody>(res)).toEqual({
      status: "not_connected",
    });

    await seedGoogleAccount(t.actor.userId, { scope: LOGIN_SCOPE });
    res = await api("GET", "/google/status", { cookie: t.cookie });
    expect(await readJson<StatusBody>(res)).toEqual({
      status: "not_connected",
    });
  });

  it("connected dan reconnect_required", async () => {
    const connected = await createTestActor();
    await seedGoogleAccount(connected.actor.userId);
    const res1 = await api("GET", "/google/status", {
      cookie: connected.cookie,
    });
    expect(await readJson<StatusBody>(res1)).toEqual({ status: "connected" });

    const stale = await createTestActor();
    await seedGoogleAccount(stale.actor.userId, { refreshToken: null });
    const res2 = await api("GET", "/google/status", { cookie: stale.cookie });
    expect(await readJson<StatusBody>(res2)).toEqual({
      status: "reconnect_required",
    });
  });

  it("tanpa session → 401", async () => {
    const res = await api("GET", "/google/status");
    expect(res.status).toBe(401);
  });
});

describe("POST /api/google/test", () => {
  it("sukses: 5 email dan 5 event dengan link authuser, hanya host Google", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId);
    const spy = mockGoogle();

    const res = await api("POST", "/google/test", { cookie: t.cookie });
    expect(res.status).toBe(200);
    const body = await readJson<{
      emails: { link: string | null }[];
      events: { link: string }[];
    }>(res);
    expect(body.emails).toHaveLength(5);
    expect(body.events).toHaveLength(5);
    for (const email of body.emails) {
      expect(email.link).toContain("authuser=");
    }
    for (const event of body.events) {
      expect(event.link).toContain("authuser=");
    }
    const hosts = new Set(
      spy.mock.calls.map(
        ([input]) =>
          new URL(input instanceof Request ? input.url : String(input)).host,
      ),
    );
    expect([...hosts].sort()).toEqual([
      "gmail.googleapis.com",
      "www.googleapis.com",
    ]);
  });

  it("belum terhubung → 409 conflict tanpa fetch", async () => {
    const t = await createTestActor();
    const spy = vi.spyOn(globalThis, "fetch");
    const res = await api("POST", "/google/test", { cookie: t.cookie });
    expect(res.status).toBe(409);
    expect((await readJson<ErrorBody>(res)).error.code).toBe("conflict");
    expect(spy).not.toHaveBeenCalled();
  });

  it("perlu reconnect → 409 google_reconnect_required tanpa fetch", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId, { refreshToken: null });
    const spy = vi.spyOn(globalThis, "fetch");
    const res = await api("POST", "/google/test", { cookie: t.cookie });
    expect(res.status).toBe(409);
    expect((await readJson<ErrorBody>(res)).error.code).toBe(
      "google_reconnect_required",
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it("Gmail 401 → 409 google_reconnect_required, lalu status reconnect_required", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId);
    mockGoogle({ gmailStatus: 401 });

    const res = await api("POST", "/google/test", { cookie: t.cookie });
    expect(res.status).toBe(409);
    expect((await readJson<ErrorBody>(res)).error.code).toBe(
      "google_reconnect_required",
    );
    expect(await readRefreshToken(t.actor.userId)).toBeNull();

    const status = await api("GET", "/google/status", { cookie: t.cookie });
    expect(await readJson<StatusBody>(status)).toEqual({
      status: "reconnect_required",
    });
  });

  it("Gmail 500 → 502 upstream_error", async () => {
    const t = await createTestActor();
    await seedGoogleAccount(t.actor.userId);
    mockGoogle({ gmailStatus: 500 });
    const res = await api("POST", "/google/test", { cookie: t.cookie });
    expect(res.status).toBe(502);
    expect((await readJson<ErrorBody>(res)).error.code).toBe("upstream_error");
  });
});
