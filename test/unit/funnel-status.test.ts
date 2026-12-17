import { describe, expect, it } from "vitest";
import {
  initialStatus,
  isClosedFunnelStatus,
  stageKeysForStatus,
  statusAfterStageChange,
  statusOfStage,
} from "../../shared/funnel-status";

describe("statusOfStage", () => {
  it("mengikuti grup stage, penutup jadi Won/Lost", () => {
    expect(statusOfStage("presentation")).toBe("above_funnel");
    expect(statusOfStage("demo_solution")).toBe("above_funnel");
    expect(statusOfStage("sizing")).toBe("in_funnel");
    expect(statusOfStage("poc")).toBe("in_funnel");
    expect(statusOfStage("tech_proposal")).toBe("commit");
    expect(statusOfStage("close_won")).toBe("won");
    expect(statusOfStage("close_lost")).toBe("lost");
  });
});

describe("statusAfterStageChange", () => {
  it("stage pindah grup menggeser status ke grup itu", () => {
    expect(
      statusAfterStageChange({
        status: "above_funnel",
        previousStage: "presentation",
        nextStage: "sizing",
        nextClose: null,
      }),
    ).toBe("in_funnel");
  });

  it("stage di grup yang sama mempertahankan status manual", () => {
    expect(
      statusAfterStageChange({
        status: "commit",
        previousStage: "sizing",
        nextStage: "poc",
        nextClose: null,
      }),
    ).toBe("commit");
  });

  it("stage penutup menentukan Won/Lost, juga dari Dropped", () => {
    expect(
      statusAfterStageChange({
        status: "dropped",
        previousStage: "poc",
        nextStage: "close_lost",
        nextClose: "close_lost",
      }),
    ).toBe("lost");
  });

  it("stage penutup dihapus: dibuka lagi di grup stage terakhir", () => {
    expect(
      statusAfterStageChange({
        status: "won",
        previousStage: "close_won",
        nextStage: "tech_proposal",
        nextClose: null,
      }),
    ).toBe("commit");
    expect(
      statusAfterStageChange({
        status: "lost",
        previousStage: "close_lost",
        nextStage: null,
        nextClose: null,
      }),
    ).toBe("above_funnel");
  });

  it("Dropped tidak berubah oleh stage non-final; tanpa stage status tetap", () => {
    expect(
      statusAfterStageChange({
        status: "dropped",
        previousStage: "presentation",
        nextStage: "tech_proposal",
        nextClose: null,
      }),
    ).toBe("dropped");
    expect(
      statusAfterStageChange({
        status: "in_funnel",
        previousStage: "sizing",
        nextStage: null,
        nextClose: null,
      }),
    ).toBe("in_funnel");
  });

  it("stage pertama tidak menurunkan status manual, hanya menaikkan", () => {
    expect(
      statusAfterStageChange({
        status: "commit",
        previousStage: null,
        nextStage: "presentation",
        nextClose: null,
      }),
    ).toBe("commit");
  });

  it("stage pertama yang lebih maju menaikkan status", () => {
    expect(
      statusAfterStageChange({
        status: "above_funnel",
        previousStage: null,
        nextStage: "tech_proposal",
        nextClose: null,
      }),
    ).toBe("commit");
  });
});

describe("stageKeysForStatus", () => {
  it("Won/Lost memastikan satu stage penutup yang sesuai", () => {
    expect(stageKeysForStatus(["sizing", "close_lost"], "won")).toEqual([
      "sizing",
      "close_won",
    ]);
    expect(stageKeysForStatus(["sizing"], "lost")).toEqual([
      "sizing",
      "close_lost",
    ]);
  });

  it("status lain membuang stage penutup", () => {
    expect(stageKeysForStatus(["poc", "close_won"], "in_funnel")).toEqual([
      "poc",
    ]);
    expect(stageKeysForStatus(["close_won"], "dropped")).toEqual([]);
  });
});

describe("initialStatus", () => {
  it("dari stage tertinggi, penutup menang, tanpa stage = Above funnel", () => {
    expect(initialStatus([])).toBe("above_funnel");
    expect(initialStatus(["presentation", "poc"])).toBe("in_funnel");
    expect(initialStatus(["tech_proposal", "close_won"])).toBe("won");
  });

  it("Won, Lost, dan Dropped adalah status tertutup", () => {
    expect(isClosedFunnelStatus("won")).toBe(true);
    expect(isClosedFunnelStatus("dropped")).toBe(true);
    expect(isClosedFunnelStatus("commit")).toBe(false);
  });
});
