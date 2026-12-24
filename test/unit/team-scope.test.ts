import { describe, expect, it } from "vitest";
import {
  groupByDivision,
  type TeamRef,
  teamScope,
  teamScopeLabel,
} from "../../src/lib/team-scope";

const access: TeamRef[] = [
  { id: "ps1", name: "PS 1", division: "ps" },
  { id: "ps2", name: "PS 2", division: "ps" },
  { id: "tps1", name: "TPS 1", division: "tps" },
  { id: "tps2", name: "TPS 2", division: "tps" },
];

describe("groupByDivision", () => {
  it("TPS dulu lalu PS, divisi kosong dibuang", () => {
    expect(groupByDivision(access).map((g) => g.division)).toEqual([
      "tps",
      "ps",
    ]);
    expect(groupByDivision(access.slice(0, 2)).map((g) => g.division)).toEqual([
      "ps",
    ]);
  });

  it("Marketing paling akhir", () => {
    const marketing: TeamRef = {
      id: "mkt",
      name: "Marketing",
      division: "marketing",
    };
    expect(
      groupByDivision([marketing, ...access]).map((g) => g.division),
    ).toEqual(["tps", "ps", "marketing"]);
  });
});

describe("teamScope", () => {
  it("semua tim, apa pun urutannya", () => {
    expect(teamScope(access, ["tps2", "ps1", "tps1", "ps2"])).toEqual({
      kind: "all",
    });
  });

  it("satu divisi penuh", () => {
    expect(teamScope(access, ["tps1", "tps2"])).toEqual({
      kind: "division",
      division: "tps",
    });
    expect(teamScopeLabel(teamScope(access, ["ps2", "ps1"]))).toBe("Semua PS");
  });

  it("satu tim memakai namanya", () => {
    expect(teamScopeLabel(teamScope(access, ["ps2"]))).toBe("PS 2");
  });

  it("kombinasi lintas divisi", () => {
    expect(teamScope(access, ["tps1", "ps1"])).toEqual({
      kind: "custom",
      count: 2,
    });
  });

  it("divisi tunggal yang hanya berisi satu tim tetap dibaca sebagai satu tim", () => {
    const mixed: TeamRef[] = [access[0], access[2], access[3]];
    expect(teamScope(mixed, ["ps1"])).toMatchObject({ kind: "single" });
  });

  it("ID di luar access diabaikan", () => {
    expect(teamScope(access, ["tps1", "nope"])).toMatchObject({
      kind: "single",
    });
  });
});
