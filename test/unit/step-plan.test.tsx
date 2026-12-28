import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { planOf, StepPlan } from "@/components/ai/step-plan";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    search,
    children,
  }: {
    search: { project: string };
    children: ReactNode;
  }) => createElement("a", { href: `?project=${search.project}` }, children),
}));

const deal = (changes: object = {}) => ({
  id: "deal-1",
  customer: "PT Contoh",
  products: ["Demo"],
  owner: "Sari",
  current_stage: "poc",
  is_closed: false,
  deal_value: 2_750_000_000,
  deal_currency: "IDR",
  target_close_month: "2026-09",
  days_since_update: 61,
  poc_end: "2026-12-18",
  poc_result: null,
  target_close_overdue: true,
  poc_overdue: false,
  ...changes,
});
const output = (step: object = {}) => ({
  ok: true,
  plan: {
    title: "Next action",
    steps: [
      { action: "Isi hasil POC", priority: "now", deals: [deal()], ...step },
    ],
  },
});
function render(step?: object): string {
  const plan = planOf(output(step));
  if (!plan) throw new Error("rencana tidak dikenali");
  const html = renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(StepPlan, { plan, onDraft: vi.fn() }),
    ),
  );
  // Intl memakai spasi yang tidak bisa dipotong di angka ringkas.
  return html.replaceAll("\u00a0", " ");
}

describe("kartu langkah AI", () => {
  it("menampilkan tindakan, prioritas, dan data deal", () => {
    const html = render({ reason: "Sudah lama diam." });
    for (const text of [
      "Next action",
      "1 langkah",
      "Isi hasil POC",
      "Sekarang",
      "Sudah lama diam.",
      "?project=deal-1",
      "PIC Sari, Rp 2,8 M, 61 hari tanpa update",
      "Siapkan draf",
      "Target close <time",
      'dateTime="2026-09"',
      "September 2026 (Q3 FY26)",
      "</time>, sudah lewat",
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toMatch(/POC selesai 18 Des\w* 2026</);
  });

  it("tidak menampilkan jadwal POC yang hasilnya sudah ada", () => {
    const html = render({ deals: [deal({ poc_result: "success" })] });
    expect(html).not.toContain("POC selesai");
  });

  it("meringkas banyak deal", () => {
    const deals = [1, 2, 3].map((n) => deal({ id: `deal-${n}` }));
    const html = render({ deals });
    expect(html).toContain("Lihat 1 deal lainnya");
    expect(html).not.toContain("?project=deal-3");
    expect(render({ more: 4 })).toContain("Dan 4 deal lain");
  });

  it("menolak output yang gagal atau tidak dikenal", () => {
    expect(planOf({ ok: false, message: "x" })).toBeNull();
    expect(planOf(output({ priority: "soon" }))).toBeNull();
    expect(planOf(null)).toBeNull();
  });
});
