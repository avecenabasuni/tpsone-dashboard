import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../src/lib/api";
import { setSelected } from "../../src/lib/tenant-selection";

afterEach(() => {
  setSelected([]);
  vi.restoreAllMocks();
});

describe("klien HTTP", () => {
  it("mengirim filter terenkode dan pilihan tim tanpa body", async () => {
    setSelected(["a", "b"]);
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({}));
    await api.api.projects.$get({
      query: { q: "A&B + test", page: "2", sort: undefined },
    });
    const [url, init] = spy.mock.calls[0] ?? [];
    expect(url).toBe("/api/projects?q=A%26B+%2B+test&page=2");
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get("X-Tenant-Ids")).toBe("a,b");
  });

  it("menjaga override tim dan respons 401 asli", async () => {
    setSelected(["a"]);
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("", { status: 401 }));
    await api.api.products.$get(
      { query: { active: "1" } },
      { headers: { "X-Tenant-Ids": "b" } },
    );
    const res = await api.api.me.$get();
    expect(res.status).toBe(401);
    expect(
      new Headers(spy.mock.calls[0]?.[1]?.headers).get("X-Tenant-Ids"),
    ).toBe("b");
    expect(
      new Headers(spy.mock.calls[1]?.[1]?.headers).has("X-Tenant-Ids"),
    ).toBe(false);
  });

  it("mengodekan setiap parameter path dan mengirim JSON termasuk saat DELETE", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({}));
    await api.api.projects[":id"].comments[":commentId"].$patch({
      param: { id: "a/b", commentId: "x?#" },
      json: { body: "edit" },
    });
    expect(spy.mock.calls[0]?.[0]).toBe("/api/projects/a%2Fb/comments/x%3F%23");
    const json = { confirm_name: "A" };
    await api.api.tenants[":id"].$delete({ param: { id: "a" }, json });
    const init = spy.mock.calls[1]?.[1];
    expect(init?.method).toBe("DELETE");
    expect(init?.body).toBe(JSON.stringify(json));
    expect(new Headers(init?.headers).get("Content-Type")).toBe(
      "application/json",
    );
  });
});
