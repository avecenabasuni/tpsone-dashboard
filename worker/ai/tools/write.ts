// Tool AI untuk menulis data. Di MVP hanya `add_stage`, dan hanya berjalan
// setelah pengguna menyetujui usulannya (`toolApproval` di `streamText`).
// Tool tidak mengakses DB langsung. Penulisan lewat service yang sama dengan
// dashboard, dengan actor session dan `source = "ai"`.
import { tool } from "ai";
import { z } from "zod";
import { isoDateSchema } from "../../../shared/schemas/common";
import { STAGE_KEYS } from "../../../shared/stages";
import type { ServiceCtx } from "../../services/context";
import { addStage } from "../../services/stages";
import { DB_BUDGET_EXHAUSTED_MESSAGE, type TurnBudget } from "../budget";
import { runTool, toolFailure } from "./result";

/**
 * Query D1 terburuk untuk `add_stage` (satu `batch()` = 1 query), dipesan
 * sebelum tool berjalan. Dihitung dari jalur happy path `addStage`:
 * - 1: `loadActiveProject` (project aktif dan pemiliknya).
 * - 1: `loadProjectStages` (cek duplikat dan penutup).
 * - 1: `batch()` berisi insert stage, update cache project, dan audit.
 * - 4: `getProject` untuk balasan: `selectProjects`, `selectProjectProducts`,
 *   `loadSettings` (aging), dan `loadProjectStages`.
 * Jalur gagal memakai lebih sedikit query, jadi angka ini batas atas.
 */
export const ADD_STAGE_DB_QUERIES = 7;

export type WriteToolOptions = {
  requestId?: string;
  budget: TurnBudget;
};

export function createWriteTools(ctx: ServiceCtx, options: WriteToolOptions) {
  const { budget, requestId } = options;

  return {
    add_stage: tool({
      description:
        "Mengusulkan stage baru untuk satu project. Tool ini baru berjalan setelah pengguna menekan Setujui di kartu usulan. Panggil get_project lebih dulu.",
      inputSchema: z.object({
        project_id: z.string().min(1).max(64),
        stage: z.enum(STAGE_KEYS),
        date: isoDateSchema,
        reason: z.string().trim().max(300).optional(),
      }),
      execute: (input) =>
        runTool(
          "add_stage",
          requestId,
          async () => {
            if (!budget.tryDb(ADD_STAGE_DB_QUERIES)) {
              return toolFailure(
                "budget_exhausted",
                DB_BUDGET_EXHAUSTED_MESSAGE,
              );
            }
            // `reason` tidak diteruskan ke service, jadi tidak masuk ke data
            // project. Nilainya tetap ada di riwayat chat.
            const project = await addStage(ctx, input.project_id, {
              stage: input.stage,
              date: input.date,
            });
            return {
              project: {
                id: project.id,
                customer: project.customer.name,
                current_stage: project.current_stage,
                is_closed: project.is_closed,
                funnel_status: project.funnel_status,
                stages: project.stages.map((s) => ({
                  stage: s.stage,
                  date: s.date,
                })),
              },
            };
          },
          "Terjadi kesalahan saat menyimpan stage.",
        ),
    }),
  };
}
