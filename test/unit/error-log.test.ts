import { DrizzleQueryError } from "drizzle-orm/errors";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onError } from "../../worker/middleware/error";

afterEach(() => vi.restoreAllMocks());

describe("onError: isi log", () => {
  it("parameter query Drizzle (misalnya teks chat) tidak ikut dicatat", async () => {
    const app = new Hono();
    app.onError(onError);
    app.get("/x", () => {
      throw new DrizzleQueryError(
        "insert into chat_messages (id, parts_json) values (?, ?)",
        ["m1", "teks chat rahasia"],
        new Error("D1_ERROR: database is locked"),
      );
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    const response = await app.request("/x");

    expect(response.status).toBe(500);
    const logged = log.mock.calls.map((args) => String(args[0])).join("\n");
    expect(logged).not.toContain("teks chat rahasia");
    expect(logged).toContain("D1_ERROR: database is locked");
  });
});
