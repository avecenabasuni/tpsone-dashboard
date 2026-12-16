// Penulisan stage yang berjalan bersamaan (dua tab, atau nanti AI dan user).
//
// Service mengecek aturan dari daftar stage yang dibaca sebelum batch, jadi dua
// request bersamaan bisa sama-sama lolos cek. Yang dijamin di sini:
// - Cache `current_stage` dan `is_closed` selalu dihitung dari baris
//   `project_stages` di dalam batch, bukan dari snapshot request.
// - Indeks unik parsial menjamin paling banyak satu stage penutup per project.
//
// Request lewat `fetch` di test berjalan bergiliran, jadi service dipanggil
// langsung dengan `Promise.allSettled` supaya pembacaan kedua request terjadi
// sebelum batch mana pun ditulis.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { StageCreateInput } from "../../shared/schemas/stage";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import { getDb, schema } from "../../worker/db/client";
import { isUniqueConstraintError } from "../../worker/db/errors";
import { AppError } from "../../worker/errors";
import type { ServiceCtx } from "../../worker/services/context";
import { addStage as addStageService } from "../../worker/services/stages";
import type { TestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createOwnedProject,
  expectCacheConsistent,
  jakartaOffset,
} from "../helpers/project-fixtures";
import { firstTenantScope, orgScopeFor } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

function ctxFor(actor: TestActor): ServiceCtx {
  return {
    db: getDb(env),
    actor: actor.actor,
    source: "manual",
    now: Date.now(),
    tenants: firstTenantScope(),
    org: orgScopeFor(actor.actor),
  };
}

/** Dua penambahan stage yang dijalankan bersamaan langsung lewat service. */
function addTogether(
  actor: TestActor,
  projectId: string,
  inputs: [StageCreateInput, StageCreateInput],
) {
  return Promise.allSettled(
    inputs.map((input) => addStageService(ctxFor(actor), projectId, input)),
  );
}

async function stageRows(projectId: string) {
  return getDb(env)
    .select({ stage: schema.projectStages.stage })
    .from(schema.projectStages)
    .where(eq(schema.projectStages.projectId, projectId));
}

describe("stage yang ditulis bersamaan", () => {
  it("cache tetap sama dengan baris stage walaupun dua request lolos cek bersamaan", async () => {
    const { staff, project } = await createOwnedProject();

    // Hasil gabungan (poc, closed) berbeda dari hasil masing-masing request
    // jika cache dihitung dari snapshot: (close_won, closed) atau (poc, open).
    const results = await addTogether(staff, project.id, [
      { stage: "close_won", date: jakartaOffset(-10) },
      { stage: "poc", date: jakartaOffset(-1) },
    ]);

    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    await expectCacheConsistent(staff, project.id);
  });

  it("Close Won dan Close Lost bersamaan: satu tersimpan, yang lain 409", async () => {
    const { staff, project } = await createOwnedProject();

    const results = await addTogether(staff, project.id, [
      { stage: "close_won" },
      { stage: "close_lost" },
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason = (rejected[0] as PromiseRejectedResult).reason;
    expect(reason).toBeInstanceOf(AppError);
    expect((reason as AppError).code).toBe("conflict");
    expect(await stageRows(project.id)).toHaveLength(1);
    await expectCacheConsistent(staff, project.id);
  });

  it("indeks unik parsial menolak stage penutup kedua di database", async () => {
    const { staff, project } = await createOwnedProject();
    const created = await addStage(staff, project.id, { stage: "close_won" });
    expect(created.status).toBe(201);

    const error = await getDb(env)
      .insert(schema.projectStages)
      .values({
        id: crypto.randomUUID(),
        projectId: project.id,
        stage: "close_lost",
        date: jakartaOffset(0),
        createdBy: staff.actor.personnelId,
        createdAt: Date.now(),
        tenantId: FIRST_TENANT_ID,
      })
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(isUniqueConstraintError(error)).toBe(true);
    expect(await stageRows(project.id)).toHaveLength(1);
  });
});
