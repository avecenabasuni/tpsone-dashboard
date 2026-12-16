// Alur usulan `add_stage` dengan approval (Task 12.5). Model dan route dipakai
// lewat `handleChat`, sama seperti `ai-chat.test.ts`.
import { env } from "cloudflare:workers";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { ChatRequest } from "../../shared/schemas/chat";
import type { OrgScope } from "../../shared/types";
import { handleChat } from "../../worker/ai/chat";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import type { ServiceCtx } from "../../worker/services/context";
import { countingDb } from "../helpers/counting-db";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  failingModel,
  scriptedModel,
  textStep,
  toolCallStep,
  toolCallsStep,
} from "../helpers/mock-model";
import {
  createOwnedProject,
  jakartaOffset,
  jakartaToday,
  addStage as postStage,
  readDetail,
} from "../helpers/project-fixtures";
import { allAuditRows } from "../helpers/seed-data";
import {
  firstTenantScope,
  loadOrgScope,
  orgScopeFor,
} from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

type Chunk = Record<string, unknown>;

async function setSetting(
  actor: TestActor,
  key: string,
  value: unknown,
): Promise<void> {
  await getDb(env)
    .insert(schema.appSettings)
    .values({
      key,
      valueJson: JSON.stringify(value),
      updatedAt: Date.now(),
      updatedBy: actor.actor.personnelId,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { valueJson: JSON.stringify(value) },
    });
}

function makeCtx(
  actor: TestActor,
  db = getDb(env),
  org: OrgScope = orgScopeFor(actor.actor),
): ServiceCtx {
  return {
    db,
    actor: actor.actor,
    source: "manual",
    now: Date.now(),
    tenants: firstTenantScope(),
    org,
  };
}

/** Model yang mencatat prompt setiap panggilan (untuk memeriksa respons approval). */
function recordingModel(steps: Chunk[][]) {
  const prompts: unknown[] = [];
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      prompts.push(options.prompt);
      const chunks = steps[calls];
      calls += 1;
      if (!chunks) throw new Error("tidak ada langkah tiruan tersisa");
      return { stream: convertArrayToReadableStream(chunks as never[]) };
    },
  });
  return { model, prompts, callCount: () => calls };
}

function userTurn(threadId: string, text: string) {
  return {
    thread_id: threadId,
    message: {
      id: crypto.randomUUID(),
      role: "user" as const,
      parts: [{ type: "text" as const, text }],
    },
  };
}

async function runBody(
  ctx: ServiceCtx,
  body: Parameters<typeof handleChat>[0]["body"],
  model: MockLanguageModelV4,
) {
  const pending: Promise<unknown>[] = [];
  const response = await handleChat({
    ctx,
    env,
    body,
    waitUntil: (p) => {
      pending.push(p);
    },
    deps: { createModel: () => model },
  });
  const text = await response.text();
  await Promise.all(pending);
  return { text };
}

/** Giliran user yang meminta usulan add_stage, lalu berhenti di approval. */
async function requestStage(
  actor: TestActor,
  threadId: string,
  calls: [projectId: string, stage: string, date: string][],
  org?: OrgScope,
) {
  const { model } = scriptedModel([
    toolCallsStep(
      calls.map(([project_id, stage, date]): [string, unknown] => [
        "add_stage",
        { project_id, stage, date },
      ]),
    ),
  ]);
  const { text } = await runBody(
    makeCtx(actor, getDb(env), org),
    userTurn(threadId, "update project"),
    model,
  );
  return { text };
}

type StoredMessage = {
  id: string;
  role: string;
  parts: Array<Record<string, unknown>>;
};

/** Pesan di thread, urut waktu (sama seperti riwayat yang dibaca server). */
async function storedMessages(threadId: string): Promise<StoredMessage[]> {
  const rows = await getDb(env)
    .select()
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.threadId, threadId));
  return rows
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((row) => ({
      id: row.id,
      role: row.role,
      parts: JSON.parse(row.partsJson) as Array<Record<string, unknown>>,
    }));
}

async function lastAssistant(threadId: string): Promise<StoredMessage> {
  const found = (await storedMessages(threadId)).filter(
    (m) => m.role === "assistant",
  );
  const last = found.at(-1);
  if (!last) throw new Error("pesan assistant tidak ditemukan");
  return last;
}

/** Id approval dari tool part `add_stage` yang menunggu keputusan. */
async function pendingApprovalIds(threadId: string): Promise<string[]> {
  const message = await lastAssistant(threadId);
  return message.parts
    .filter((p) => p.type === "tool-add_stage")
    .map((p) => (p.approval as { id: string }).id);
}

function toolPartsOf(message: StoredMessage) {
  return message.parts.filter((p) => p.type === "tool-add_stage");
}

async function stageRows(projectId: string) {
  return getDb(env)
    .select()
    .from(schema.projectStages)
    .where(eq(schema.projectStages.projectId, projectId));
}

async function stageAudits() {
  return (await allAuditRows()).filter((r) => r.entity === "project_stage");
}

function approvalBody(
  threadId: string,
  approvals: Array<{ approval_id: string; approved: boolean; reason?: string }>,
): ChatRequest {
  return { thread_id: threadId, approvals };
}

async function expectAppError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

describe("usulan add_stage dengan approval", () => {
  it("(1) model meminta add_stage: stream berisi approval, tidak ada penulisan, id pesan sama", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    const before = {
      stages: (await stageRows(staff.project.id)).length,
      audits: (await stageAudits()).length,
    };

    const { model } = scriptedModel([
      toolCallStep("add_stage", {
        project_id: staff.project.id,
        stage: "presentation",
        date: jakartaToday(),
      }),
    ]);
    const { text } = await runBody(
      makeCtx(actor),
      userTurn(threadId, "update project"),
      model,
    );

    const messageId = /"messageId":"([^"]+)"/.exec(text)?.[1];
    expect(messageId).toBeDefined();
    expect(await stageRows(staff.project.id)).toHaveLength(before.stages);
    expect((await stageAudits()).length).toBe(before.audits);

    const assistant = await lastAssistant(threadId);
    expect(assistant.id).toBe(messageId);
    const [part] = toolPartsOf(assistant);
    expect(part?.state).toBe("approval-requested");
  });

  it("(2) approve: stage tertulis, audit source ai, baris pesan assistant yang sama diperbarui", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    await requestStage(actor, threadId, [
      [staff.project.id, "presentation", jakartaToday()],
    ]);
    const [approvalId] = await pendingApprovalIds(threadId);
    expect(approvalId).toBeDefined();

    const second = recordingModel([textStep("Sudah tercatat.")]);
    await runBody(
      makeCtx(actor),
      approvalBody(threadId, [
        { approval_id: approvalId ?? "", approved: true },
      ]),
      second.model,
    );

    const rows = await stageRows(staff.project.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      stage: "presentation",
      date: jakartaToday(),
    });
    const detail = await readDetail(actor, staff.project.id);
    expect(detail.current_stage).toBe("presentation");

    const audits = (await stageAudits()).filter(
      (r) => r.entityId === rows[0]?.id,
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      source: "ai",
      actorPersonnelId: actor.actor.personnelId,
      action: "create",
    });

    const assistants = (await storedMessages(threadId)).filter(
      (m) => m.role === "assistant",
    );
    expect(assistants).toHaveLength(1);
    expect(toolPartsOf(assistants[0] as StoredMessage)[0]?.state).toBe(
      "output-available",
    );
  });

  it("(3) approval yang sama dikirim lagi → 409, stage tetap satu", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    await requestStage(actor, threadId, [
      [staff.project.id, "presentation", jakartaToday()],
    ]);
    const [approvalId] = await pendingApprovalIds(threadId);
    const body = approvalBody(threadId, [
      { approval_id: approvalId ?? "", approved: true },
    ]);
    await runBody(makeCtx(actor), body, scriptedModel([textStep("ok")]).model);

    await expectAppError(
      runBody(makeCtx(actor), body, scriptedModel([textStep("ok")]).model),
      "conflict",
    );
    expect(await stageRows(staff.project.id)).toHaveLength(1);
  });

  it("(4) tolak: tidak ada penulisan, part output-denied, model menerima approved:false", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    await requestStage(actor, threadId, [
      [staff.project.id, "presentation", jakartaToday()],
    ]);
    const [approvalId] = await pendingApprovalIds(threadId);
    const auditsBefore = (await stageAudits()).length;

    const second = recordingModel([textStep("Baik, tidak dicatat.")]);
    await runBody(
      makeCtx(actor),
      approvalBody(threadId, [
        { approval_id: approvalId ?? "", approved: false },
      ]),
      second.model,
    );

    expect(await stageRows(staff.project.id)).toHaveLength(0);
    expect((await stageAudits()).length).toBe(auditsBefore);
    const stored = toolPartsOf(await lastAssistant(threadId))[0];
    expect(stored?.state).toBe("output-denied");
    // SDK tidak meneruskan `approved: false` ke model. Model menerima hasil
    // tool bertipe `execution-denied`, dan itu yang memberi tahu bahwa aksi ditolak.
    expect(JSON.stringify(second.prompts[0])).toContain('"execution-denied"');
  });

  it("(5) staff menyetujui usulan untuk project staff lain → not_found (di luar jangkauan), tanpa penulisan", async () => {
    const owner = await createOwnedProject();
    const other = await createTestActor({ role: "staff" });
    await setSetting(other, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    await requestStage(other, threadId, [
      [owner.project.id, "presentation", jakartaToday()],
    ]);
    const [approvalId] = await pendingApprovalIds(threadId);

    await runBody(
      makeCtx(other),
      approvalBody(threadId, [
        { approval_id: approvalId ?? "", approved: true },
      ]),
      scriptedModel([textStep("Gagal.")]).model,
    );

    expect(await stageRows(owner.project.id)).toHaveLength(0);
    const [part] = toolPartsOf(await lastAssistant(threadId));
    expect(part?.output).toMatchObject({ ok: false, code: "not_found" });
  });

  it("(6) atasan menyetujui usulan untuk project bawahannya → berhasil", async () => {
    const manager = await createTestActor({ role: "manager" });
    const subordinate = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    const owner = await createOwnedProject({ actor: subordinate });
    const org = await loadOrgScope(manager.actor);
    await setSetting(manager, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    await requestStage(
      manager,
      threadId,
      [[owner.project.id, "presentation", jakartaToday()]],
      org,
    );
    const [approvalId] = await pendingApprovalIds(threadId);

    await runBody(
      makeCtx(manager, getDb(env), org),
      approvalBody(threadId, [
        { approval_id: approvalId ?? "", approved: true },
      ]),
      scriptedModel([textStep("Tercatat.")]).model,
    );

    expect(await stageRows(owner.project.id)).toHaveLength(1);
  });

  it("(7) stage yang sudah ada → ok:false conflict; tanggal masa depan → ok:false validation", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const created = await postStage(actor, staff.project.id, {
      stage: "presentation",
      date: jakartaToday(),
    });
    expect(created.ok).toBe(true);

    const duplicateThread = crypto.randomUUID();
    await requestStage(actor, duplicateThread, [
      [staff.project.id, "presentation", jakartaToday()],
    ]);
    const [dupId] = await pendingApprovalIds(duplicateThread);
    await runBody(
      makeCtx(actor),
      approvalBody(duplicateThread, [
        { approval_id: dupId ?? "", approved: true },
      ]),
      scriptedModel([textStep("Duplikat.")]).model,
    );
    const dupPart = toolPartsOf(await lastAssistant(duplicateThread))[0];
    expect(dupPart?.output).toMatchObject({ ok: false, code: "conflict" });

    const futureThread = crypto.randomUUID();
    await requestStage(actor, futureThread, [
      [staff.project.id, "demo_solution", jakartaOffset(1)],
    ]);
    const [futureId] = await pendingApprovalIds(futureThread);
    await runBody(
      makeCtx(actor),
      approvalBody(futureThread, [
        { approval_id: futureId ?? "", approved: true },
      ]),
      scriptedModel([textStep("Masa depan.")]).model,
    );
    const futurePart = toolPartsOf(await lastAssistant(futureThread))[0];
    expect(futurePart?.output).toMatchObject({ ok: false, code: "validation" });
  });

  it("(8) validasi approval: thread orang lain 403, id tidak dikenal 409, pesan terakhir user 409, satu dari dua dijawab 400", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    const stranger = await createTestActor({ role: "manager" });
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    await requestStage(actor, threadId, [
      [staff.project.id, "presentation", jakartaToday()],
    ]);
    const [approvalId] = await pendingApprovalIds(threadId);
    const ok = [{ approval_id: approvalId ?? "", approved: true }];

    await expectAppError(
      runBody(
        makeCtx(stranger),
        approvalBody(threadId, ok),
        scriptedModel([textStep("x")]).model,
      ),
      "forbidden",
    );
    await expectAppError(
      runBody(
        makeCtx(actor),
        approvalBody(threadId, [
          { approval_id: "tidak-dikenal", approved: true },
        ]),
        scriptedModel([textStep("x")]).model,
      ),
      "conflict",
    );

    // Thread yang pesan terakhirnya dari user (model gagal, tidak ada balasan).
    const userLast = crypto.randomUUID();
    await runBody(makeCtx(actor), userTurn(userLast, "halo"), failingModel());
    await expectAppError(
      runBody(
        makeCtx(actor),
        approvalBody(userLast, [{ approval_id: "x", approved: true }]),
        scriptedModel([textStep("x")]).model,
      ),
      "conflict",
    );

    // Dua usulan dalam satu pesan, hanya satu yang dijawab.
    const twoThread = crypto.randomUUID();
    await requestStage(actor, twoThread, [
      [staff.project.id, "presentation", jakartaToday()],
      [staff.project.id, "sizing", jakartaToday()],
    ]);
    const [firstId] = await pendingApprovalIds(twoThread);
    await expectAppError(
      runBody(
        makeCtx(actor),
        approvalBody(twoThread, [
          { approval_id: firstId ?? "", approved: true },
        ]),
        scriptedModel([textStep("x")]).model,
      ),
      "validation",
    );
  });

  it("(9) batas harian tercapai: approval tetap berhasil dan tidak menambah hitungan", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    await setSetting(actor, "ai_model", "vendor/model-tes");
    await setSetting(actor, "ai_daily_limit", 1);
    const threadId = crypto.randomUUID();
    await requestStage(actor, threadId, [
      [staff.project.id, "presentation", jakartaToday()],
    ]);
    const [approvalId] = await pendingApprovalIds(threadId);

    const userCount = async () =>
      (await storedMessages(threadId)).filter((m) => m.role === "user").length;
    expect(await userCount()).toBe(1);

    const second = scriptedModel([textStep("Tercatat.")]);
    await runBody(
      makeCtx(actor),
      approvalBody(threadId, [
        { approval_id: approvalId ?? "", approved: true },
      ]),
      second.model,
    );
    expect(second.callCount()).toBe(1);
    expect(await userCount()).toBe(1);
    expect(await stageRows(staff.project.id)).toHaveLength(1);
  });

  it("(10) approval + add_stage + satu langkah teks ≤ 40 query D1", async () => {
    const staff = await createOwnedProject();
    const actor = staff.staff;
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    await requestStage(actor, threadId, [
      [staff.project.id, "presentation", jakartaToday()],
    ]);
    const [approvalId] = await pendingApprovalIds(threadId);

    const counter = countingDb();
    await runBody(
      makeCtx(actor, counter.db),
      approvalBody(threadId, [
        { approval_id: approvalId ?? "", approved: true },
      ]),
      scriptedModel([textStep("Tercatat.")]).model,
    );
    expect(counter.count()).toBeLessThanOrEqual(40);
  });
});
