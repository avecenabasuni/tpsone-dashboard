import { env } from "cloudflare:workers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_D1_RUNS, d1Runs, parseRuns } from "../helpers/fc-runs";

describe("d1Runs", () => {
  it("memakai 20 jika FC_RUNS kosong atau tidak valid", () => {
    expect(parseRuns(undefined)).toBe(DEFAULT_D1_RUNS);
    expect(parseRuns("")).toBe(20);
    expect(parseRuns("abc")).toBe(20);
    expect(parseRuns("0")).toBe(20);
    expect(parseRuns("-5")).toBe(20);
    expect(parseRuns("2.5")).toBe(20);
    expect(parseRuns(" 100 ")).toBe(100);
  });

  it("membaca binding FC_RUNS dari runtime Workers", () => {
    expect(typeof env.FC_RUNS).toBe("string");
    expect(d1Runs()).toBe(parseRuns(env.FC_RUNS));
  });

  it("menjalankan fc.assert dengan jumlah iterasi d1Runs()", async () => {
    let runs = 0;
    await fc.assert(
      fc.asyncProperty(fc.integer(), fc.integer(), async (a, b) => {
        runs += 1;
        expect(a + b).toBe(b + a);
      }),
      { numRuns: d1Runs() },
    );
    expect(runs).toBe(d1Runs());
  });
});
