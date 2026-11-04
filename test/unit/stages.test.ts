import { describe, expect, it } from "vitest";
import {
  deriveStageState,
  isCloseStage,
  STAGE_KEYS,
  STAGES,
  type StageEvent,
  stageOf,
} from "../../shared/stages";

describe("deriveStageState", () => {
  it("daftar kosong berarti belum ada stage dan belum close", () => {
    expect(deriveStageState([])).toEqual({
      current_stage: null,
      is_closed: false,
    });
  });

  it("stage dengan tanggal terbaru menjadi current_stage", () => {
    const events: StageEvent[] = [
      { stage: "presentation", date: "2026-05-01" },
      { stage: "poc", date: "2026-05-03" },
      { stage: "sizing", date: "2026-05-02" },
    ];
    expect(deriveStageState(events)).toEqual({
      current_stage: "poc",
      is_closed: false,
    });
  });

  it("tanggal sama: order stage tertinggi yang menang, tanpa bergantung urutan input", () => {
    const forward: StageEvent[] = [
      { stage: "presentation", date: "2026-05-01" },
      { stage: "demo_solution", date: "2026-05-01" },
    ];
    expect(deriveStageState(forward).current_stage).toBe("demo_solution");
    expect(deriveStageState([...forward].reverse()).current_stage).toBe(
      "demo_solution",
    );
  });

  it("tanggal sama antara in funnel dan commit: tech_proposal menang", () => {
    const events: StageEvent[] = [
      { stage: "tech_proposal", date: "2026-05-04" },
      { stage: "poc", date: "2026-05-04" },
    ];
    expect(deriveStageState(events).current_stage).toBe("tech_proposal");
  });

  it("close_won atau close_lost membuat is_closed true", () => {
    expect(
      deriveStageState([
        { stage: "poc", date: "2026-05-01" },
        { stage: "close_won", date: "2026-05-02" },
      ]),
    ).toEqual({ current_stage: "close_won", is_closed: true });

    expect(
      deriveStageState([{ stage: "close_lost", date: "2026-05-02" }]),
    ).toEqual({ current_stage: "close_lost", is_closed: true });
  });

  it("close dengan tanggal lebih awal tetap membuat is_closed, dan current_stage mengikuti tanggal terbaru", () => {
    expect(
      deriveStageState([
        { stage: "close_won", date: "2026-05-01" },
        { stage: "poc", date: "2026-05-05" },
      ]),
    ).toEqual({ current_stage: "poc", is_closed: true });
  });

  it("tanpa event close, is_closed false", () => {
    expect(
      deriveStageState([{ stage: "tech_proposal", date: "2026-05-01" }])
        .is_closed,
    ).toBe(false);
  });
});

describe("definisi STAGES", () => {
  it("urutan order 1 sampai 8 dan kunci unik", () => {
    expect(STAGES.map((stage) => stage.order)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(new Set(STAGE_KEYS).size).toBe(STAGES.length);
  });

  it("warna mengikuti tabel di design.md", () => {
    expect(stageOf("presentation").color).toBe("blue");
    expect(stageOf("demo_solution").color).toBe("blue");
    expect(stageOf("sizing").color).toBe("amber");
    expect(stageOf("assessment").color).toBe("amber");
    expect(stageOf("poc").color).toBe("orange");
    expect(stageOf("tech_proposal").color).toBe("purple");
    expect(stageOf("close_won").color).toBe("green");
    expect(stageOf("close_lost").color).toBe("red");
  });

  it("hanya close_won dan close_lost yang dianggap penutup", () => {
    expect(isCloseStage("close_won")).toBe(true);
    expect(isCloseStage("close_lost")).toBe(true);
    expect(isCloseStage("poc")).toBe(false);
  });
});
