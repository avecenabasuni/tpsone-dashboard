import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { version } from "../../package.json";

describe("GET /api/health", () => {
  it("membalas 200 dengan status dan version dari package.json", async () => {
    const response = await exports.default.fetch(
      "https://example.com/api/health",
    );

    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      status: string;
      version: string;
    };
    expect(body.status).toBe("ok");
    expect(body.version).toBe(version);
    expect(body.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
