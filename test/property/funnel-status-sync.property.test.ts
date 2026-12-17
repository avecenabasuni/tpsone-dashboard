// Status funnel bersama: aturan SQL di `projectCacheStatement` (stage-rules.ts)
// harus sama dengan aturan murni `statusAfterStageChange` (shared/funnel-status.ts)
// untuk urutan acak perubahan stage (form dan API stage) dan status manual.
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import {
  FUNNEL_STATUSES,
  type FunnelStatus,
  statusAfterStageChange,
} from "../../shared/funnel-status";
import { isCloseStage, STAGE_KEYS, type StageKey } from "../../shared/stages";
import type { ProjectDetailView } from "../../shared/types";
import { api } from "../helpers/api";
import { d1Runs } from "../helpers/fc-runs";
import {
  addStage,
  createOwnedProject,
  expectCacheConsistent,
  jakartaOffset,
  readDetail,
} from "../helpers/project-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const OPEN_STAGES = STAGE_KEYS.filter((key) => !isCloseStage(key));

type Op =
  | { kind: "keys"; open: StageKey[]; close: StageKey | null }
  | { kind: "status"; status: FunnelStatus }
  | { kind: "add"; stage: StageKey; daysAgo: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant("keys" as const),
    open: fc.subarray(OPEN_STAGES),
    close: fc.constantFrom<StageKey | null>(null, "close_won", "close_lost"),
  }),
  fc.record({
    kind: fc.constant("status" as const),
    status: fc.constantFrom(...FUNNEL_STATUSES),
  }),
  fc.record({
    kind: fc.constant("add" as const),
    stage: fc.constantFrom(...OPEN_STAGES),
    daysAgo: fc.integer({ min: 1, max: 30 }),
  }),
);

function closeOf(detail: ProjectDetailView): StageKey | null {
  return detail.stages.find((row) => isCloseStage(row.stage))?.stage ?? null;
}

describe("status funnel: SQL sama dengan aturan murni", () => {
  it("urutan acak stage dan status manual", async () => {
    const { staff, project } = await createOwnedProject();
    await fc.assert(
      fc.asyncProperty(
        fc.array(opArb, { minLength: 1, maxLength: 6 }),
        async (ops) => {
          for (const op of ops) {
            const before = await readDetail(staff, project.id);
            let response: Response;
            if (op.kind === "keys") {
              response = await api("PATCH", `/projects/${project.id}`, {
                cookie: staff.cookie,
                body: {
                  stage_keys: op.close ? [...op.open, op.close] : op.open,
                },
              });
            } else if (op.kind === "status") {
              response = await api("PATCH", `/projects/${project.id}`, {
                cookie: staff.cookie,
                body: { funnel_status: op.status },
              });
            } else {
              response = await addStage(staff, project.id, {
                stage: op.stage,
                date: jakartaOffset(-op.daysAgo),
              });
            }
            const after = await readDetail(staff, project.id);
            if (!response.ok) {
              // Ditolak (mis. stage sudah ada, penutup harus terakhir): tidak berubah.
              expect(after.funnel_status).toBe(before.funnel_status);
              continue;
            }
            const expected =
              op.kind === "status" && op.status !== before.funnel_status
                ? op.status
                : statusAfterStageChange({
                    status: before.funnel_status,
                    previousStage: before.current_stage,
                    nextStage: after.current_stage,
                    nextClose: closeOf(after),
                  });
            expect(after.funnel_status).toBe(expected);
            await expectCacheConsistent(staff, project.id);
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 600_000);
});
