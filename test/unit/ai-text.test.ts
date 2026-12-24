import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { dealIdsOf, readableAnswer } from "@/lib/ai-text";

const ids = new Set(["deal-5", "deal-50"]);

describe("readableAnswer", () => {
  it.each([
    ["isi `poc_result` dulu", "isi hasil POC dulu"],
    ["(Yoga, tech_proposal, Rp1)", "(Yoga, Tech Proposal, Rp1)"],
    ["Sumber: `funnel_summary`", "Sumber: ringkasan funnel"],
    ["isi tanggal selesai POC (`poc_end`) ya", "isi tanggal selesai POC ya"],
    ["**PT A** – `deal-50` → isi catatan", "**PT A** → isi catatan"],
    ["PT A / HPE, `deal-50`, target", "PT A / HPE, target"],
    ["PT A (deal-5) dan PT B (id: `deal-50`).", "PT A dan PT B."],
  ])("%s", (text, expected) => {
    expect(readableAnswer(text, ids)).toBe(expected);
  });

  it("membiarkan kata biasa, kode lain, dan id yang tidak dikenal", () => {
    const text = "Deal won minggu ini, sizing selesai. `npm` deal-500 a_b";
    expect(readableAnswer(text, ids)).toBe(text);
  });
});

it("dealIdsOf mengambil id dari semua hasil tool di percakapan", () => {
  const part = (output: unknown) => ({
    type: "tool-x",
    state: "output-available",
    output,
  });
  const messages = [
    {
      id: "1",
      role: "assistant",
      parts: [
        { type: "text", text: "x" },
        part({ projects: [{ id: "a" }, { id: 7 }, null] }),
        part({ project: { id: "b" } }),
        part(null),
        part("teks"),
      ],
    },
  ] as unknown as UIMessage[];
  expect([...dealIdsOf(messages)].sort()).toEqual(["a", "b"]);
});
