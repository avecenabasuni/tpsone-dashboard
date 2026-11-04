import { describe, expect, it } from "vitest";
import { bantPocDecision, bantPriority } from "../../shared/bant";

describe("bantPriority", () => {
  it.each([
    [0, "low"],
    [25, "low"],
    [50, "medium"],
    [75, "high"],
    [100, "high"],
  ] as const)("total %i menghasilkan %s", (total, expected) => {
    expect(bantPriority(total)).toBe(expected);
  });
});

describe("bantPocDecision", () => {
  it.each([
    [0, "reject"],
    [25, "reject"],
    [50, "review"],
    [75, "approve"],
    [100, "approve"],
  ] as const)("total %i menghasilkan %s", (total, expected) => {
    expect(bantPocDecision(total)).toBe(expected);
  });
});
