// Tool show_chart di chat: spesifikasi valid dikembalikan sebagai grafik,
// spesifikasi tidak konsisten dikembalikan ok:false supaya model memperbaiki.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { handleChat } from "../../worker/ai/chat";
import { getDb, schema } from "../../worker/db/client";
import type { ServiceCtx } from "../../worker/services/context";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { scriptedModel, textStep, toolCallStep } from "../helpers/mock-model";
import { firstTenantScope, orgScopeFor } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function enableModel(actor: TestActor): Promise<void> {
  await getDb(env)
    .insert(schema.appSettings)
    .values({
      key: "ai_model",
      valueJson: JSON.stringify("vendor/model-tes"),
      updatedAt: Date.now(),
      updatedBy: actor.actor.personnelId,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { valueJson: JSON.stringify("vendor/model-tes") },
    });
}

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

async function chatWith(actor: TestActor, chartInput: unknown) {
  const { model } = scriptedModel([
    toolCallStep("show_chart", chartInput as Record<string, unknown>),
    textStep("Ini grafiknya."),
  ]);
  const pending: Promise<unknown>[] = [];
  const response = await handleChat({
    ctx: ctxFor(actor),
    env,
    body: {
      thread_id: crypto.randomUUID(),
      message: {
        id: crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text: "Buat grafik project per bulan" }],
      },
    },
    waitUntil: (p) => {
      pending.push(p);
    },
    deps: { createModel: () => model },
  });
  const text = await response.text();
  await Promise.all(pending);
  return text;
}

describe("show_chart", () => {
  it("spesifikasi valid dikembalikan sebagai output grafik", async () => {
    const actor = await createTestActor({ role: "staff" });
    await enableModel(actor);
    const text = await chatWith(actor, {
      type: "bar",
      title: "Project per bulan",
      unit: "number",
      categories: ["Okt", "Nov", "Des"],
      series: [{ name: "Project", values: [3, 5, 4] }],
    });
    expect(text).toContain("tool-output-available");
    expect(text).toContain('"chart"');
    expect(text).toContain("Project per bulan");
    expect(text).not.toContain("invalid_chart");
  });

  it("jumlah nilai tidak sama dengan kategori: ok:false invalid_chart", async () => {
    const actor = await createTestActor({ role: "staff" });
    await enableModel(actor);
    const text = await chatWith(actor, {
      type: "line",
      title: "Tren",
      unit: "number",
      categories: ["Okt", "Nov", "Des"],
      series: [{ name: "Project", values: [3, 5] }],
    });
    expect(text).toContain("invalid_chart");
  });
});
