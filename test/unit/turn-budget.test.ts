import { describe, expect, it } from "vitest";
import { TURN_LIMITS, TurnBudget } from "../../worker/ai/budget";

describe("TurnBudget (Task 11.1)", () => {
  it("batas default 24 panggilan Google dan 3 read_email", () => {
    expect(TURN_LIMITS).toEqual({ googleCalls: 24, readEmail: 3 });
    const budget = new TurnBudget();
    expect(budget.remainingGoogle()).toBe(24);
  });

  it("memesan panggilan sampai habis, lalu menolak tanpa memesan", () => {
    const budget = new TurnBudget();
    expect(budget.tryGoogle(9)).toBe(true);
    expect(budget.tryGoogle(9)).toBe(true);
    expect(budget.remainingGoogle()).toBe(6);
    expect(budget.tryGoogle(7)).toBe(false);
    expect(budget.remainingGoogle()).toBe(6);
    expect(budget.tryGoogle(6)).toBe(true);
    expect(budget.remainingGoogle()).toBe(0);
    expect(budget.tryGoogle(1)).toBe(false);
    expect(budget.googleUsed).toBe(24);
  });

  it("read_email maksimal 3 per giliran", () => {
    const budget = new TurnBudget();
    expect(budget.tryReadEmail()).toBe(true);
    expect(budget.tryReadEmail()).toBe(true);
    expect(budget.tryReadEmail()).toBe(true);
    expect(budget.tryReadEmail()).toBe(false);
    expect(budget.readEmailUsed).toBe(3);
  });

  it("batas kustom dan n negatif ditolak", () => {
    const budget = new TurnBudget({ googleCalls: 2, readEmail: 1 });
    expect(budget.tryGoogle(-1)).toBe(false);
    expect(budget.tryGoogle(3)).toBe(false);
    expect(budget.tryGoogle(2)).toBe(true);
  });
});
