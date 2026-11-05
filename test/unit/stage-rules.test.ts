import { describe, expect, it } from "vitest";
import { AppError } from "../../worker/errors";
import { toStageConflict } from "../../worker/services/stage-rules";

describe("toStageConflict", () => {
  it("pelanggaran indeks unik menjadi 409", () => {
    const error = new Error("Failed query", {
      cause: new Error(
        "UNIQUE constraint failed: project_stages.project_id, project_stages.stage",
      ),
    });

    const mapped = toStageConflict(error);

    expect(mapped).toBeInstanceOf(AppError);
    expect((mapped as AppError).status).toBe(409);
  });

  it("error lain dikembalikan apa adanya", () => {
    const error = new Error("boom");

    expect(toStageConflict(error)).toBe(error);
  });
});
