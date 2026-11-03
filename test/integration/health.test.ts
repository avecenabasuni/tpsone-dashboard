import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("GET /api/health", () => {
  it("membalas 200 dengan status dan version", async () => {
    const response = await exports.default.fetch(
      "https://example.com/api/health",
    );

    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      status: string;
      version: string;
    };
    expect(body.status).toBe("ok");
    expect(typeof body.version).toBe("string");
    expect(body.version.length).toBeGreaterThan(0);
  });
});
