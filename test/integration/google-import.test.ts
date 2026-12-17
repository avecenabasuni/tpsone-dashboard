// Import pintar dari Google Calendar dan Gmail: pindai, korelasi, konfirmasi,
// simpan bertahap, dan isolasi antar user.
import { env } from "cloudflare:workers";
import { MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  ImportBatchDetail,
  ImportCandidateView,
  ProjectDetailView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import {
  commitImportCandidates,
  getImportBatch,
  ignoreImportSource,
  listImportBatches,
  scanGoogle,
  skipImportCandidates,
  updateImportCandidate,
} from "../../worker/services/google-import";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { seedGoogleAccount } from "../helpers/google-account";
import { createOwnedProject, readDetail } from "../helpers/project-fixtures";
import { createServiceCtxForTest, loadOrgScope } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

beforeEach(async () => {
  // Model bawaan dipakai lewat createModel palsu; tanpa ai_model, tidak ada kandidat.
  await getDb(env)
    .insert(schema.appSettings)
    .values({
      key: "ai_model",
      valueJson: JSON.stringify("vendor/tes"),
      updatedAt: Date.now(),
      updatedBy: null,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { valueJson: JSON.stringify("vendor/tes") },
    });
});

const RANGE = {
  from: "2026-06-01",
  to: "2026-06-30",
  sources: ["calendar", "gmail"] as ("calendar" | "gmail")[],
};

type AiItem = Record<string, unknown>;

function aiItem(index: number, overrides: AiItem): AiItem {
  return {
    index,
    target: "ignore",
    confidence: 80,
    summary: "ringkasan",
    customer: null,
    activity_type: null,
    product: null,
    funnel_status: null,
    deal_value: null,
    currency: null,
    cert_name: null,
    cert_issuer: null,
    cert_kind: null,
    cert_passed: null,
    ...overrides,
  };
}

/** Model palsu: `decide(judul)` menentukan item AI per judul sumber di prompt. */
function fakeModel(decide: (title: string) => AiItem | null) {
  let calls = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      calls += 1;
      const lines = (
        options.prompt as unknown as { content: string | { text?: string }[] }[]
      )
        .flatMap((m) =>
          typeof m.content === "string"
            ? [m.content]
            : m.content.map((c) => c.text ?? ""),
        )
        .join("\n")
        .split("\n");
      const items: AiItem[] = [];
      for (const line of lines) {
        const m = /^#(\d+) \[[^\]]+\] \S+ \| (.+?)(?: \| dari:.*)?$/.exec(line);
        if (!m) continue;
        const item = decide(m[2] as string);
        if (item) items.push({ ...item, index: Number(m[1]) });
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ items }) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 5, text: 5, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
  return { model, calls: () => calls };
}

type FakeEvent = { id: string; summary: string; start: string; link?: string };
type FakeMail = {
  id: string;
  subject: string;
  from: string;
  date: string;
  internalDate: number;
  snippet?: string;
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });
}

function fakeGoogle(events: FakeEvent[], mails: FakeMail[]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "www.googleapis.com") {
      return json({
        items: events.map((e) => ({
          id: e.id,
          summary: e.summary,
          start: { dateTime: e.start },
          end: { dateTime: e.start },
          organizer: { email: "organizer@berca.co.id" },
          attendees: [{ email: "cust@customer.co.id" }],
          htmlLink:
            e.link ?? `https://www.google.com/calendar/event?eid=${e.id}`,
        })),
      });
    }
    if (url.host === "gmail.googleapis.com") {
      if (url.pathname.endsWith("/messages")) {
        return json({
          messages: mails.map((m) => ({ id: m.id, threadId: `t-${m.id}` })),
        });
      }
      const id = url.pathname.split("/").pop();
      const mail = mails.find((m) => m.id === id);
      if (!mail) return new Response("{}", { status: 404 });
      return json({
        id: mail.id,
        threadId: `t-${mail.id}`,
        internalDate: String(mail.internalDate),
        snippet: mail.snippet ?? "cuplikan",
        payload: {
          headers: [
            { name: "From", value: mail.from },
            { name: "To", value: "me@berca.co.id" },
            { name: "Subject", value: mail.subject },
            { name: "Date", value: mail.date },
            { name: "Message-ID", value: `<${mail.id}@mail.gmail.com>` },
          ],
        },
      });
    }
    throw new Error(`fetch tak terduga: ${url.host}`);
  }) as typeof fetch;
}

function uid(): string {
  return crypto.randomUUID().slice(0, 8);
}

type Scenario = {
  staff: TestActor;
  customerName: string;
  projectId: string;
  titles: { meeting: string; deal: string; cert: string; news: string };
  events: FakeEvent[];
  mails: FakeMail[];
};

async function scenario(): Promise<Scenario> {
  const { staff, project } = await createOwnedProject();
  await seedGoogleAccount(staff.actor.userId);
  const s = uid();
  const titles = {
    meeting: `Demo Veeam ${s}`,
    deal: `Penawaran Veeam ${s}`,
    cert: `Hasil ujian VMCE ${s}`,
    news: `Newsletter Mingguan ${s}`,
  };
  return {
    staff,
    customerName: project.customer.name,
    projectId: project.id,
    titles,
    events: [
      {
        id: `ev-${s}`,
        summary: titles.meeting,
        start: "2026-06-02T09:00:00+07:00",
      },
    ],
    mails: [
      {
        id: `m1-${s}`,
        subject: titles.deal,
        from: `Budi <budi-${s}@customer.co.id>`,
        date: "Tue, 9 Jun 2026 10:00:00 +0700",
        internalDate: Date.parse("2026-06-09T03:00:00Z"),
      },
      {
        id: `m2-${s}`,
        subject: titles.cert,
        from: `Pearson <no-reply-${s}@pearsonvue.com>`,
        date: "Wed, 10 Jun 2026 10:00:00 +0700",
        internalDate: Date.parse("2026-06-10T03:00:00Z"),
      },
      {
        id: `m3-${s}`,
        subject: titles.news,
        from: `News <news-${s}@vendor.com>`,
        date: "Thu, 11 Jun 2026 10:00:00 +0700",
        internalDate: Date.parse("2026-06-11T03:00:00Z"),
      },
    ],
  };
}

function decider(sc: Scenario) {
  return (title: string): AiItem | null => {
    if (title === sc.titles.meeting) {
      return aiItem(0, {
        target: "activity",
        summary: "Demo Veeam ke customer",
        customer: sc.customerName,
        confidence: 91.4,
      });
    }
    if (title === sc.titles.deal) {
      return aiItem(0, {
        target: "project",
        summary: "Customer minta penawaran Veeam",
        customer: sc.customerName,
        funnel_status: "commit",
        deal_value: 1500000.6,
        currency: "IDR",
      });
    }
    if (title === sc.titles.cert) {
      return aiItem(0, {
        target: "certification",
        summary: "Lulus ujian VMCE",
        cert_name: "Veeam VMCE",
        cert_issuer: "Veeam",
        cert_kind: "certification",
        cert_passed: true,
      });
    }
    if (title === sc.titles.news) {
      return aiItem(0, { target: "ignore", summary: "newsletter" });
    }
    return null;
  };
}

async function runScan(
  sc: Scenario,
  overrides: { events?: FakeEvent[]; mails?: FakeMail[] } = {},
  input = RANGE,
) {
  const fake = fakeModel(decider(sc));
  const ctx = createServiceCtxForTest(sc.staff.actor, {
    org: await loadOrgScope(sc.staff.actor),
  });
  const batch = await scanGoogle(ctx, env, input, {
    fetchFn: fakeGoogle(
      overrides.events ?? sc.events,
      overrides.mails ?? sc.mails,
    ),
    model: { createModel: () => fake.model },
  });
  return { batch, ctx, fake };
}

function byTitle(batch: ImportBatchDetail, title: string): ImportCandidateView {
  const found = batch.candidates.find((c) => c.source.title === title);
  if (!found) throw new Error(`kandidat ${title} tidak ada`);
  return found;
}

async function candidateRow(id: string) {
  const rows = await getDb(env)
    .select()
    .from(schema.importCandidates)
    .where(eq(schema.importCandidates.id, id));
  return rows[0];
}

describe("scanGoogle", () => {
  it("menyusun kandidat dari Calendar dan Gmail dengan korelasi ke project open", async () => {
    const sc = await scenario();
    const { batch, fake } = await runScan(sc);

    expect(fake.calls()).toBe(1);
    expect(batch.item_count).toBe(4);
    expect(batch.counts).toEqual({
      pending: 4,
      imported: 0,
      skipped: 0,
      failed: 0,
    });
    expect(batch.from).toBe(RANGE.from);
    expect(batch.to).toBe(RANGE.to);
    expect(batch.sources).toEqual(["calendar", "gmail"]);
    expect(batch.candidates).toHaveLength(4);

    const meeting = byTitle(batch, sc.titles.meeting);
    expect(meeting.target).toBe("activity");
    expect(meeting.source.kind).toBe("calendar");
    expect(meeting.source.date).toBe("2026-06-02");
    expect(meeting.confidence).toBe(91);
    expect(meeting.fields.customer).toBe(sc.customerName);
    expect(meeting.fields.date).toBe("2026-06-02");
    expect(meeting.match).toEqual({
      kind: "project",
      id: sc.projectId,
      label: sc.customerName,
    });
    expect(meeting.source.link).toContain("calendar");
    expect(meeting.status).toBe("pending");

    const deal = byTitle(batch, sc.titles.deal);
    expect(deal.target).toBe("project");
    expect(deal.source.kind).toBe("gmail");
    expect(deal.source.date).toBe("2026-06-09");
    expect(deal.fields.funnel_status).toBe("commit");
    expect(deal.fields.deal_value).toBe(1500001);
    expect(deal.fields.currency).toBe("IDR");
    expect(deal.match?.kind).toBe("project");
    expect(deal.match?.id).toBe(sc.projectId);

    const cert = byTitle(batch, sc.titles.cert);
    expect(cert.target).toBe("certification");
    expect(cert.fields.cert_name).toBe("Veeam VMCE");
    expect(cert.fields.cert_kind).toBe("certification");
    expect(cert.fields.cert_status).toBe("pass");
    expect(cert.match).toBeNull();

    const news = byTitle(batch, sc.titles.news);
    expect(news.target).toBe("ignore");
    expect(news.match).toBeNull();
  });

  it("customer tanpa project open dikorelasikan sebagai customer", async () => {
    const sc = await scenario();
    await getDb(env)
      .update(schema.projects)
      .set({ isClosed: true })
      .where(eq(schema.projects.id, sc.projectId));
    const { batch } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);
    expect(meeting.match?.kind).toBe("customer");
    expect(meeting.match?.label).toBe(sc.customerName);
  });

  it("nama customer yang tak dikenal tidak dikorelasikan", async () => {
    const sc = await scenario();
    const fake = fakeModel((title) =>
      title === sc.titles.meeting
        ? aiItem(0, {
            target: "activity",
            customer: `Perusahaan Tak Ada ${uid()}`,
          })
        : null,
    );
    const ctx = createServiceCtxForTest(sc.staff.actor);
    const batch = await scanGoogle(ctx, env, RANGE, {
      fetchFn: fakeGoogle(sc.events, []),
      model: { createModel: () => fake.model },
    });
    expect(batch.candidates[0]?.match).toBeNull();
  });

  it("item yang tidak dijawab AI menjadi Abaikan", async () => {
    const sc = await scenario();
    const fake = fakeModel(() => null);
    const ctx = createServiceCtxForTest(sc.staff.actor);
    const batch = await scanGoogle(ctx, env, RANGE, {
      fetchFn: fakeGoogle(sc.events, sc.mails),
      model: { createModel: () => fake.model },
    });
    expect(batch.candidates.every((c) => c.target === "ignore")).toBe(true);
  });

  it("pindai ulang tidak menggandakan sumber yang sudah pernah dipindai", async () => {
    const sc = await scenario();
    const first = await runScan(sc);
    expect(first.batch.item_count).toBe(4);

    const second = await runScan(sc);
    expect(second.batch.item_count).toBe(0);
    expect(second.batch.candidates).toEqual([]);
    expect(second.fake.calls()).toBe(0);

    const rows = await getDb(env)
      .select()
      .from(schema.importCandidates)
      .where(
        eq(schema.importCandidates.personnelId, sc.staff.actor.personnelId),
      );
    expect(rows).toHaveLength(4);
  });

  it("sumber baru di pindai ulang tetap masuk, yang lama dilewati", async () => {
    const sc = await scenario();
    await runScan(sc);
    const extra: FakeMail = {
      id: `m4-${uid()}`,
      subject: sc.titles.deal,
      from: "Lain <lain@customer.co.id>",
      date: "Fri, 12 Jun 2026 10:00:00 +0700",
      internalDate: Date.parse("2026-06-12T03:00:00Z"),
    };
    const { batch } = await runScan(sc, { mails: [...sc.mails, extra] });
    expect(batch.item_count).toBe(1);
    expect(batch.candidates[0]?.source.date).toBe("2026-06-12");
  });

  it("abaikan pengirim lalu pindai ulang: pengirim itu dilewati", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const news = byTitle(batch, sc.titles.news);

    const result = await ignoreImportSource(ctx, news.id, "sender");
    expect(result.value).toMatch(/^news-.*@vendor\.com$/);
    expect((await candidateRow(news.id))?.status).toBe("skipped");

    // Email baru dari pengirim yang sama dengan id lain tetap dibuang.
    const again: FakeMail = {
      id: `m5-${uid()}`,
      subject: `Newsletter lain ${uid()}`,
      from: `News <${result.value}>`,
      date: "Fri, 12 Jun 2026 10:00:00 +0700",
      internalDate: Date.parse("2026-06-12T03:00:00Z"),
    };
    const rescan = await runScan(sc, { events: [], mails: [again] });
    expect(rescan.batch.item_count).toBe(0);
  });

  it("abaikan judul menyaring judul yang sama (dinormalkan) di pindai berikutnya", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const news = byTitle(batch, sc.titles.news);
    const result = await ignoreImportSource(ctx, news.id, "title");
    expect(result.value).toBe(sc.titles.news.toLowerCase());

    const same: FakeMail = {
      id: `m6-${uid()}`,
      subject: sc.titles.news.toUpperCase(),
      from: "Siapa Saja <siapa@lain.com>",
      date: "Fri, 12 Jun 2026 10:00:00 +0700",
      internalDate: Date.parse("2026-06-12T03:00:00Z"),
    };
    const rescan = await runScan(sc, { events: [], mails: [same] });
    expect(rescan.batch.item_count).toBe(0);
  });

  it("maksimal 50 item per pindai", async () => {
    const sc = await scenario();
    const many: FakeEvent[] = Array.from({ length: 60 }, (_, i) => ({
      id: `bulk-${uid()}-${i}`,
      summary: `Rapat ${i}`,
      start: "2026-06-03T09:00:00+07:00",
    }));
    const { batch } = await runScan(sc, { events: many, mails: [] });
    expect(batch.item_count).toBeLessThanOrEqual(50);
    expect(batch.candidates.length).toBe(batch.item_count);
  });

  it("hanya sumber yang dipilih yang dibaca", async () => {
    const sc = await scenario();
    const { batch } = await runScan(sc, {}, { ...RANGE, sources: ["gmail"] });
    expect(batch.candidates.every((c) => c.source.kind === "gmail")).toBe(true);
    expect(batch.item_count).toBe(3);
  });

  it("riwayat batch memuat hasil pindai milik sendiri", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const list = await listImportBatches(ctx);
    expect(list.items.map((b) => b.id)).toContain(batch.id);
    const mine = list.items.find((b) => b.id === batch.id);
    expect(mine?.counts.pending).toBe(4);
  });
});

describe("API /api/google-import", () => {
  it("Google belum terhubung: 409 dengan arahan ke Settings > Profil", async () => {
    const staff = await createTestActor({ role: "staff" });
    const res = await api("POST", "/google-import/scan", {
      cookie: staff.cookie,
      body: RANGE,
    });
    expect(res.status).toBe(409);
    const body = await readJson<ErrorBody>(res);
    expect(body.error.message).toContain("Settings > Profil");
  });

  it("rentang lebih dari 31 hari dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const res = await api("POST", "/google-import/scan", {
      cookie: staff.cookie,
      body: { from: "2026-05-01", to: "2026-06-30", sources: ["gmail"] },
    });
    expect(res.status).toBe(400);
    const body = await readJson<ErrorBody>(res);
    expect(body.error.fields).toHaveProperty("to");
  });

  it("tanggal akhir sebelum tanggal awal dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const res = await api("POST", "/google-import/scan", {
      cookie: staff.cookie,
      body: { from: "2026-06-10", to: "2026-06-01", sources: ["gmail"] },
    });
    expect(res.status).toBe(400);
  });

  it("sumber kosong dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const res = await api("POST", "/google-import/scan", {
      cookie: staff.cookie,
      body: { from: "2026-06-01", to: "2026-06-10", sources: [] },
    });
    expect(res.status).toBe(400);
    const body = await readJson<ErrorBody>(res);
    expect(body.error.fields).toHaveProperty("sources");
  });

  it("ids kosong atau lebih dari 50 dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    for (const ids of [[], Array.from({ length: 51 }, () => "x")]) {
      const res = await api("POST", "/google-import/commit", {
        cookie: staff.cookie,
        body: { ids },
      });
      expect(res.status).toBe(400);
    }
  });

  it("tanpa login dibalas 401", async () => {
    const res = await api("GET", "/google-import/batches");
    expect(res.status).toBe(401);
  });
});

describe("commitImportCandidates", () => {
  it("baris Aktivitas membuat aktivitas dengan evidence link sumber", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);

    const { items } = await commitImportCandidates(ctx, [meeting.id]);
    expect(items).toHaveLength(1);
    const item = items[0] as ImportCandidateView;
    expect(item.status).toBe("imported");
    expect(item.result_id).toBeTruthy();
    expect(item.error).toBeNull();

    const [activity] = await getDb(env)
      .select()
      .from(schema.activities)
      .where(eq(schema.activities.id, item.result_id as string));
    expect(activity?.personnelId).toBe(sc.staff.actor.personnelId);
    expect(activity?.date).toBe("2026-06-02");
    expect(activity?.summary).toBe("Demo Veeam ke customer");

    const evidenceRows = await getDb(env)
      .select()
      .from(schema.evidence)
      .where(eq(schema.evidence.activityId, item.result_id as string));
    expect(evidenceRows).toHaveLength(1);
    expect(JSON.stringify(evidenceRows)).toContain(
      meeting.source.link as string,
    );
  });

  it("baris Funnel tanpa korelasi project gagal dengan pesan; dengan korelasi menambah catatan dan status", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const deal = byTitle(batch, sc.titles.deal);

    // Hapus korelasi lewat PATCH: butuh project, jadi gagal.
    await updateImportCandidate(ctx, deal.id, { match_project_id: null });
    const failed = (await commitImportCandidates(ctx, [deal.id])).items[0];
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toContain("project");
    expect(failed?.result_id).toBeNull();

    // Pilih project lagi: baris failed kembali pending lalu bisa disimpan.
    const patched = await updateImportCandidate(ctx, deal.id, {
      match_project_id: sc.projectId,
    });
    expect(patched.status).toBe("pending");
    expect(patched.error).toBeNull();
    expect(patched.match?.id).toBe(sc.projectId);

    const ok = (await commitImportCandidates(ctx, [deal.id])).items[0];
    expect(ok?.status).toBe("imported");
    expect(ok?.result_id).toBe(sc.projectId);

    const detail: ProjectDetailView = await readDetail(sc.staff, sc.projectId);
    expect(detail.notes).toContain(
      "[Import email 2026-06-09] Customer minta penawaran Veeam",
    );
    expect(detail.funnel_status).toBe("commit");
  });

  it("catatan import ditambahkan ke catatan project yang sudah ada", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const deal = byTitle(batch, sc.titles.deal);
    await commitImportCandidates(ctx, [deal.id]);
    const again = await scanGoogle(ctx, env, RANGE, {
      fetchFn: fakeGoogle(
        [],
        [
          {
            id: `m7-${uid()}`,
            subject: sc.titles.deal,
            from: "Budi <budi@customer.co.id>",
            date: "Fri, 12 Jun 2026 10:00:00 +0700",
            internalDate: Date.parse("2026-06-12T03:00:00Z"),
          },
        ],
      ),
      model: { createModel: () => fakeModel(decider(sc)).model },
    });
    await commitImportCandidates(ctx, [
      (again.candidates[0] as ImportCandidateView).id,
    ]);
    const detail = await readDetail(sc.staff, sc.projectId);
    const lines = (detail.notes ?? "").split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("[Import email 2026-06-09]");
    expect(lines[1]).toContain("[Import email 2026-06-12]");
  });

  it("baris Sertifikasi membuat sertifikasi untuk actor dengan status bawaan", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const cert = byTitle(batch, sc.titles.cert);

    const item = (await commitImportCandidates(ctx, [cert.id])).items[0];
    expect(item?.status).toBe("imported");

    const [row] = await getDb(env)
      .select()
      .from(schema.certifications)
      .where(eq(schema.certifications.id, item?.result_id as string));
    expect(row?.personnelId).toBe(sc.staff.actor.personnelId);
    expect(row?.name).toBe("Veeam VMCE");
    expect(row?.issuer).toBe("Veeam");
    expect(row?.kind).toBe("certification");
    expect(row?.status).toBe("pass");
    expect(row?.date).toBe("2026-06-10");
  });

  it("baris Abaikan dilewati dan satu baris gagal tidak memblokir yang lain", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);
    const deal = byTitle(batch, sc.titles.deal);
    const cert = byTitle(batch, sc.titles.cert);
    const news = byTitle(batch, sc.titles.news);
    await updateImportCandidate(ctx, deal.id, { match_project_id: null });

    const { items } = await commitImportCandidates(ctx, [
      news.id,
      deal.id,
      meeting.id,
      cert.id,
    ]);
    const status = Object.fromEntries(items.map((i) => [i.id, i.status]));
    expect(status[news.id]).toBe("skipped");
    expect(status[deal.id]).toBe("failed");
    expect(status[meeting.id]).toBe("imported");
    expect(status[cert.id]).toBe("imported");

    const after = await getImportBatch(ctx, batch.id);
    expect(after.counts).toEqual({
      pending: 0,
      imported: 2,
      skipped: 1,
      failed: 1,
    });
  });

  it("simpan ulang membiarkan baris imported apa adanya (tidak menggandakan)", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);
    const first = (await commitImportCandidates(ctx, [meeting.id])).items[0];
    const second = (await commitImportCandidates(ctx, [meeting.id])).items[0];
    expect(second?.status).toBe("imported");
    expect(second?.result_id).toBe(first?.result_id);

    const rows = await getDb(env)
      .select()
      .from(schema.activities)
      .where(eq(schema.activities.personnelId, sc.staff.actor.personnelId));
    expect(rows).toHaveLength(1);
  });

  it("baris imported tidak bisa diubah (409)", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);
    await commitImportCandidates(ctx, [meeting.id]);
    await expect(
      updateImportCandidate(ctx, meeting.id, { target: "ignore" }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("ganti tujuan dan isian lewat PATCH dipakai saat simpan", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const news = byTitle(batch, sc.titles.news);
    const patched = await updateImportCandidate(ctx, news.id, {
      target: "activity",
      fields: { summary: "Dikoreksi user", date: "2026-06-11" },
    });
    expect(patched.target).toBe("activity");
    expect(patched.fields.summary).toBe("Dikoreksi user");

    const item = (await commitImportCandidates(ctx, [news.id])).items[0];
    expect(item?.status).toBe("imported");
    const [activity] = await getDb(env)
      .select()
      .from(schema.activities)
      .where(eq(schema.activities.id, item?.result_id as string));
    expect(activity?.summary).toBe("Dikoreksi user");
  });

  it("manager dengan bawahan tetap bisa mengimpor aktivitas dan sertifikasi miliknya", async () => {
    const manager = await createTestActor({ role: "manager" });
    await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    await seedGoogleAccount(manager.actor.userId);
    const s = uid();
    const meetingTitle = `Rapat Manager ${s}`;
    const certTitle = `Sertifikat Manager ${s}`;
    const fake = fakeModel((title) =>
      title === meetingTitle
        ? aiItem(0, { target: "activity", summary: "Rapat" })
        : title === certTitle
          ? aiItem(0, {
              target: "certification",
              cert_name: "Cert X",
              cert_kind: "certification",
              cert_passed: true,
            })
          : null,
    );
    const ctx = createServiceCtxForTest(manager.actor, {
      org: await loadOrgScope(manager.actor),
    });
    const batch = await scanGoogle(ctx, env, RANGE, {
      fetchFn: fakeGoogle(
        [
          {
            id: `evm-${s}`,
            summary: meetingTitle,
            start: "2026-06-02T09:00:00+07:00",
          },
        ],
        [
          {
            id: `mm-${s}`,
            subject: certTitle,
            from: "x <x@y.com>",
            date: "Wed, 10 Jun 2026 10:00:00 +0700",
            internalDate: Date.parse("2026-06-10T03:00:00Z"),
          },
        ],
      ),
      model: { createModel: () => fake.model },
    });
    const { items } = await commitImportCandidates(
      ctx,
      batch.candidates.map((c) => c.id),
    );
    expect(
      items.map((i) => ({ t: i.target, s: i.status, e: i.error })),
    ).toEqual(
      expect.arrayContaining([
        { t: "activity", s: "imported", e: null },
        { t: "certification", s: "imported", e: null },
      ]),
    );
  });
});

describe("skipImportCandidates", () => {
  it("menandai pending sebagai skipped dan tidak menyentuh yang imported", async () => {
    const sc = await scenario();
    const { batch, ctx } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);
    const news = byTitle(batch, sc.titles.news);
    await commitImportCandidates(ctx, [meeting.id]);
    await skipImportCandidates(ctx, [meeting.id, news.id]);
    expect((await candidateRow(meeting.id))?.status).toBe("imported");
    expect((await candidateRow(news.id))?.status).toBe("skipped");
  });
});

describe("isolasi antar user", () => {
  it("batch dan baris user lain: GET/PATCH 404, commit tidak mengimpor", async () => {
    const sc = await scenario();
    const { batch } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);
    const intruder = await createTestActor({ role: "manager", isAdmin: true });

    const get = await api("GET", `/google-import/batches/${batch.id}`, {
      cookie: intruder.cookie,
    });
    expect(get.status).toBe(404);

    const patch = await api(
      "PATCH",
      `/google-import/candidates/${meeting.id}`,
      {
        cookie: intruder.cookie,
        body: { target: "ignore" },
      },
    );
    expect(patch.status).toBe(404);

    const commit = await api("POST", "/google-import/commit", {
      cookie: intruder.cookie,
      body: { ids: [meeting.id] },
    });
    expect(commit.status).toBe(200);
    expect((await readJson<{ items: unknown[] }>(commit)).items).toEqual([]);
    expect((await candidateRow(meeting.id))?.status).toBe("pending");

    const skip = await api("POST", "/google-import/skip", {
      cookie: intruder.cookie,
      body: { ids: [meeting.id] },
    });
    expect(skip.status).toBe(200);
    expect((await candidateRow(meeting.id))?.status).toBe("pending");

    const ignore = await api("POST", "/google-import/ignore", {
      cookie: intruder.cookie,
      body: { candidate_id: meeting.id, kind: "title" },
    });
    expect(ignore.status).toBe(404);

    const list = await api("GET", "/google-import/batches", {
      cookie: intruder.cookie,
    });
    expect((await readJson<{ items: unknown[] }>(list)).items).toEqual([]);
  });

  it("pemilik membaca batch dan mengubah baris lewat API", async () => {
    const sc = await scenario();
    const { batch } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);

    const get = await api("GET", `/google-import/batches/${batch.id}`, {
      cookie: sc.staff.cookie,
    });
    expect(get.status).toBe(200);
    expect((await readJson<ImportBatchDetail>(get)).candidates).toHaveLength(4);

    const patch = await api(
      "PATCH",
      `/google-import/candidates/${meeting.id}`,
      {
        cookie: sc.staff.cookie,
        body: { fields: { summary: "Lewat API" } },
      },
    );
    expect(patch.status).toBe(200);
    expect((await readJson<ImportCandidateView>(patch)).fields.summary).toBe(
      "Lewat API",
    );
  });

  it("PATCH match_project_id ke project di luar visibilitas dibalas 404", async () => {
    const sc = await scenario();
    const { batch } = await runScan(sc);
    const meeting = byTitle(batch, sc.titles.meeting);
    // Project staff lain tidak terlihat oleh sc.staff.
    const other = await createOwnedProject();

    const res = await api("PATCH", `/google-import/candidates/${meeting.id}`, {
      cookie: sc.staff.cookie,
      body: { match_project_id: other.project.id },
    });
    expect(res.status).toBe(404);
    const row = await candidateRow(meeting.id);
    expect(row?.matchId).toBe(sc.projectId);
  });

  it("korelasi tidak menunjuk project milik user lain yang tak terlihat", async () => {
    const other = await createOwnedProject();
    const sc = await scenario();
    const fake = fakeModel((title) =>
      title === sc.titles.meeting
        ? aiItem(0, {
            target: "activity",
            customer: other.project.customer.name,
          })
        : null,
    );
    const ctx = createServiceCtxForTest(sc.staff.actor, {
      org: await loadOrgScope(sc.staff.actor),
    });
    const batch = await scanGoogle(ctx, env, RANGE, {
      fetchFn: fakeGoogle(sc.events, []),
      model: { createModel: () => fake.model },
    });
    const match = batch.candidates[0]?.match;
    expect(match?.kind).not.toBe("project");
  });
});
