import { afterEach, describe, expect, it, vi } from "vitest";
import { TENANT_FORBIDDEN_MESSAGE } from "../../shared/schemas/tenant";
import {
  selectionKey,
  setSelected,
  setSelectionRecovery,
  tenantChatHeaders,
  tenantFetch,
} from "../../src/lib/tenant-selection";

afterEach(() => {
  setSelected([]);
  setSelectionRecovery(null);
  vi.restoreAllMocks();
});

function forbiddenStale(): Response {
  return Response.json(
    { error: { code: "forbidden", message: TENANT_FORBIDDEN_MESSAGE } },
    { status: 403 },
  );
}

describe("tenantFetch", () => {
  it("menambah X-Tenant-Ids dari pilihan di memori", async () => {
    setSelected(["tnt_a", "tnt_b", "tnt_a"]);
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}"));
    await tenantFetch("/api/projects", { headers: { "x-lain": "1" } });
    const init = spy.mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);
    expect(headers.get("x-tenant-ids")).toBe("tnt_a,tnt_b");
    expect(headers.get("x-lain")).toBe("1");
    expect(selectionKey()).toBe("tnt_a,tnt_b");
    setSelected(["tnt_b", "tnt_a"]);
    expect(selectionKey()).toBe("tnt_a,tnt_b");
  });

  it("tidak mengirim header tanpa pilihan atau ke /api/me", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}"));
    await tenantFetch("/api/projects");
    setSelected(["tnt_a"]);
    await tenantFetch("/api/me");
    await tenantFetch("/api/me/tenant-selection", { method: "PUT" });
    for (const call of spy.mock.calls) {
      expect(new Headers(call[1]?.headers).has("x-tenant-ids")).toBe(false);
    }
  });

  it("403 pilihan basi memicu pemulihan satu kali, respons tetap dikembalikan", async () => {
    setSelected(["tnt_a"]);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      forbiddenStale(),
    );
    // Pemulihan butuh waktu, jadi request kedua tiba saat yang pertama berjalan.
    const recover = vi.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 50)),
    );
    setSelectionRecovery(recover);
    const [first, second] = await Promise.all([
      tenantFetch("/api/projects"),
      tenantFetch("/api/products"),
    ]);
    expect(first.status).toBe(403);
    expect(second.status).toBe(403);
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it("403 lain (bukan pilihan basi) tidak memicu pemulihan", async () => {
    setSelected(["tnt_a"]);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json(
        { error: { code: "forbidden", message: "Tidak diizinkan." } },
        { status: 403 },
      ),
    );
    const recover = vi.fn(async () => undefined);
    setSelectionRecovery(recover);
    await tenantFetch("/api/projects");
    expect(recover).not.toHaveBeenCalled();
  });
});

describe("tenantFetch dengan header dari pemanggil", () => {
  it("memakai X-Tenant-Ids pemanggil dan tidak memicu pemulihan", async () => {
    setSelected(["tnt_a"]);
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => forbiddenStale());
    const recover = vi.fn(async () => undefined);
    setSelectionRecovery(recover);
    await tenantFetch("/api/products", {
      headers: { "X-Tenant-Ids": "tnt_b" },
    });
    const headers = new Headers(spy.mock.calls[0]?.[1]?.headers);
    expect(headers.get("x-tenant-ids")).toBe("tnt_b");
    expect(recover).not.toHaveBeenCalled();
  });
});

describe("tenantChatHeaders", () => {
  it("dievaluasi per panggilan", () => {
    expect(tenantChatHeaders()).toEqual({});
    setSelected(["tnt_a"]);
    expect(tenantChatHeaders()).toEqual({ "X-Tenant-Ids": "tnt_a" });
    setSelected(["tnt_b", "tnt_c"]);
    expect(tenantChatHeaders()).toEqual({ "X-Tenant-Ids": "tnt_b,tnt_c" });
  });
});
