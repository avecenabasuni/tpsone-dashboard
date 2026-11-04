import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

type ErrorBody = {
  error: { code: string; message: string; requestId: string };
};

const ORIGIN = "https://example.com";

describe("format error standar dan middleware dasar", () => {
  it("membalas 401 untuk route non-publik tanpa session", async () => {
    const response = await exports.default.fetch(`${ORIGIN}/api/me`);

    expect(response.status).toBe(401);
    const body = (await response.json()) as ErrorBody;
    expect(body.error.code).toBe("unauthorized");
    expect(body.error.requestId.length).toBeGreaterThan(0);
  });

  it("membalas 403 format standar untuk POST form lintas-origin (csrf)", async () => {
    const response = await exports.default.fetch(`${ORIGIN}/api/me`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      },
      body: "a=1",
    });

    expect(response.status).toBe(403);
    const body = (await response.json()) as ErrorBody;
    expect(body.error.code).toBe("forbidden");
  });

  // Memuat Better Auth pertama kali di runtime test butuh beberapa detik.
  it("membalas 401 untuk cookie session yang tidak dikenal", async () => {
    const response = await exports.default.fetch(`${ORIGIN}/api/me`, {
      headers: { cookie: "better-auth.session_token=tidak-valid.tanda-tangan" },
    });

    expect(response.status).toBe(401);
    const body = (await response.json()) as ErrorBody;
    expect(body.error.code).toBe("unauthorized");
  }, 30_000);

  it("membalas 401, bukan 404, untuk path tidak dikenal tanpa session", async () => {
    const response = await exports.default.fetch(`${ORIGIN}/api/tidak-ada`);
    expect(response.status).toBe(401);
  });

  it("tidak memblokir /api/health", async () => {
    const response = await exports.default.fetch(`${ORIGIN}/api/health`);
    expect(response.status).toBe(200);
  });
});
