import { expect, it, vi } from "vitest";
import { fetchAllProjects } from "../../src/lib/project-export";

const get = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/api", () => ({
  api: { api: { projects: { $get: get } } },
}));

it("membatasi hasil pada 5.000 project dan mempertahankan filter lintas halaman", async () => {
  get.mockImplementation(({ query }) => {
    const offset = (Number(query.page) - 1) * Number(query.page_size);
    const items = Array.from({ length: Number(query.page_size) }, (_, i) => ({
      id: String(offset + i),
    }));
    return { ok: true, json: async () => ({ items, total: 5021 }) };
  });
  const result = await fetchAllProjects({
    page: 3,
    page_size: 20,
    funnel_status: "won",
    q: "Demo",
  });
  expect(result.total).toBe(5021);
  expect(result.items).toHaveLength(5000);
  expect(result.items[0].id).toBe("0");
  expect(result.items.at(-1)?.id).toBe("4999");
  expect(get).toHaveBeenCalledTimes(50);
  expect(get).toHaveBeenLastCalledWith({
    query: { page: "50", page_size: "100", funnel_status: "won", q: "Demo" },
  });
});
