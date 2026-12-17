// Tampilan tersimpan Funnel: CRUD, isolasi antar user, batas, validasi.
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_SAVED_VIEWS } from "../../shared/schemas/saved-views";
import type { SavedViewView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const STATE = {
  search: { status: "commit", page: 2 },
  hidden_columns: ["distributor"],
  mode: "kanban",
};

function create(actor: TestActor, name: string, state: unknown = STATE) {
  return api("POST", "/saved-views", {
    cookie: actor.cookie,
    body: { page: "funnel", name, state },
  });
}

async function createOk(
  actor: TestActor,
  name: string,
  state: unknown = STATE,
): Promise<SavedViewView> {
  const res = await create(actor, name, state);
  expect(res.status).toBe(201);
  return readJson<SavedViewView>(res);
}

async function list(actor: TestActor): Promise<SavedViewView[]> {
  const res = await api("GET", "/saved-views?page=funnel", {
    cookie: actor.cookie,
  });
  expect(res.status).toBe(200);
  return (await readJson<{ items: SavedViewView[] }>(res)).items;
}

describe("CRUD", () => {
  it("create 201 lalu list mengembalikan state utuh (round-trip)", async () => {
    const me = await createTestActor({ role: "staff" });
    const view = await createOk(me, "Deal panas");
    expect(view).toMatchObject({
      page: "funnel",
      name: "Deal panas",
      state: STATE,
    });
    expect(view.id).toBeTruthy();

    const items = await list(me);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: view.id, state: STATE });
  });

  it("state parsial diisi default; nama di-trim", async () => {
    const me = await createTestActor({ role: "staff" });
    const view = await createOk(me, "  Minimal  ", {});
    expect(view.name).toBe("Minimal");
    expect(view.state).toEqual({
      search: {},
      hidden_columns: [],
      mode: "table",
    });
  });

  it("list diurut berdasarkan nama", async () => {
    const me = await createTestActor({ role: "staff" });
    await createOk(me, "Charlie");
    await createOk(me, "Alpha");
    await createOk(me, "Bravo");
    expect((await list(me)).map((v) => v.name)).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
  });

  it("PATCH mengganti nama saja, state saja, atau keduanya", async () => {
    const me = await createTestActor({ role: "staff" });
    const view = await createOk(me, "Awal");

    const renamed = await api("PATCH", `/saved-views/${view.id}`, {
      cookie: me.cookie,
      body: { name: "Baru" },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson<SavedViewView>(renamed)).toMatchObject({
      name: "Baru",
      state: STATE,
    });

    const newState = {
      search: { q: "abc" },
      hidden_columns: [],
      mode: "table",
    };
    const restated = await api("PATCH", `/saved-views/${view.id}`, {
      cookie: me.cookie,
      body: { state: newState },
    });
    expect(restated.status).toBe(200);
    expect(await readJson<SavedViewView>(restated)).toMatchObject({
      name: "Baru",
      state: newState,
    });

    const both = await api("PATCH", `/saved-views/${view.id}`, {
      cookie: me.cookie,
      body: { name: "Dua", state: STATE },
    });
    expect(await readJson<SavedViewView>(both)).toMatchObject({
      name: "Dua",
      state: STATE,
    });
    expect((await list(me))[0]).toMatchObject({ name: "Dua", state: STATE });
  });

  it("DELETE menghapus; hapus lagi dibalas 404", async () => {
    const me = await createTestActor({ role: "staff" });
    const view = await createOk(me, "Hapus saya");
    const res = await api("DELETE", `/saved-views/${view.id}`, {
      cookie: me.cookie,
    });
    expect(res.status).toBe(200);
    expect(await readJson<{ id: string }>(res)).toEqual({ id: view.id });
    expect(await list(me)).toEqual([]);

    const again = await api("DELETE", `/saved-views/${view.id}`, {
      cookie: me.cookie,
    });
    expect(again.status).toBe(404);
  });
});

describe("isolasi antar user", () => {
  it("list hanya memuat milik sendiri", async () => {
    const a = await createTestActor({ role: "staff" });
    const b = await createTestActor({ role: "staff" });
    await createOk(a, "Milik A");
    await createOk(b, "Milik B");
    expect((await list(a)).map((v) => v.name)).toEqual(["Milik A"]);
    expect((await list(b)).map((v) => v.name)).toEqual(["Milik B"]);
  });

  it("nama yang sama boleh dipakai user berbeda", async () => {
    const a = await createTestActor({ role: "staff" });
    const b = await createTestActor({ role: "staff" });
    await createOk(a, "Sama");
    expect((await create(b, "Sama")).status).toBe(201);
  });

  it("PATCH dan DELETE view user lain dibalas 404 dan data tidak berubah", async () => {
    const a = await createTestActor({ role: "staff" });
    const b = await createTestActor({ role: "staff" });
    const view = await createOk(a, "Milik A");

    const patch = await api("PATCH", `/saved-views/${view.id}`, {
      cookie: b.cookie,
      body: { name: "Dibajak" },
    });
    expect(patch.status).toBe(404);
    const del = await api("DELETE", `/saved-views/${view.id}`, {
      cookie: b.cookie,
    });
    expect(del.status).toBe(404);
    expect((await readJson<ErrorBody>(del)).error.code).toBe("not_found");

    expect((await list(a))[0]).toMatchObject({ id: view.id, name: "Milik A" });
  });

  it("admin juga hanya melihat milik sendiri", async () => {
    const a = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const view = await createOk(a, "Pribadi");
    expect(await list(admin)).toEqual([]);
    const del = await api("DELETE", `/saved-views/${view.id}`, {
      cookie: admin.cookie,
    });
    expect(del.status).toBe(404);
  });
});

describe("batas dan duplikat", () => {
  it("maksimal 20 per user; ke-21 dibalas 409; hapus membuka slot", async () => {
    const me = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "staff" });
    let first: SavedViewView | undefined;
    for (let i = 0; i < MAX_SAVED_VIEWS; i++) {
      const v = await createOk(me, `View ${String(i).padStart(2, "0")}`);
      first ??= v;
    }
    const over = await create(me, "Kelebihan");
    expect(over.status).toBe(409);
    expect((await readJson<ErrorBody>(over)).error.code).toBe("conflict");

    // Batas per user, bukan global.
    expect((await create(other, "Lain")).status).toBe(201);

    await api("DELETE", `/saved-views/${first?.id}`, { cookie: me.cookie });
    expect((await create(me, "Kelebihan")).status).toBe(201);
  });

  it("nama duplikat dibalas 409 dengan fields.name", async () => {
    const me = await createTestActor({ role: "staff" });
    await createOk(me, "Kembar");
    const res = await create(me, "Kembar");
    expect(res.status).toBe(409);
    const body = await readJson<ErrorBody>(res);
    expect(body.error.code).toBe("conflict");
    expect(body.error.fields?.name).toBeTruthy();
    expect(await list(me)).toHaveLength(1);
  });

  it("rename ke nama yang sudah ada dibalas 409; rename ke nama sendiri lolos", async () => {
    const me = await createTestActor({ role: "staff" });
    await createOk(me, "Satu");
    const two = await createOk(me, "Dua");

    const clash = await api("PATCH", `/saved-views/${two.id}`, {
      cookie: me.cookie,
      body: { name: "Satu" },
    });
    expect(clash.status).toBe(409);
    expect((await readJson<ErrorBody>(clash)).error.fields?.name).toBeTruthy();

    const same = await api("PATCH", `/saved-views/${two.id}`, {
      cookie: me.cookie,
      body: { name: "Dua" },
    });
    expect(same.status).toBe(200);
  });
});

describe("validasi", () => {
  it("nama kosong, spasi saja, >60 karakter, karakter kontrol -> 400", async () => {
    const me = await createTestActor({ role: "staff" });
    for (const name of ["", "   ", "x".repeat(61), "ab\ncd", "a\u0000b"]) {
      const res = await create(me, name);
      expect(res.status, JSON.stringify(name)).toBe(400);
    }
    expect((await create(me, "x".repeat(60))).status).toBe(201);
  });

  it("page tidak dikenal, state tidak valid -> 400", async () => {
    const me = await createTestActor({ role: "staff" });
    const bad = [
      { page: "dashboard", name: "A", state: STATE },
      { page: "funnel", name: "A", state: { mode: "grid" } },
      { page: "funnel", name: "A", state: { hidden_columns: "x" } },
      { page: "funnel", name: "A", state: { search: { k: { nested: 1 } } } },
      { page: "funnel", name: "A" },
    ];
    for (const body of bad) {
      const res = await api("POST", "/saved-views", {
        cookie: me.cookie,
        body,
      });
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("GET tanpa atau dengan page tidak valid -> 400", async () => {
    const me = await createTestActor({ role: "staff" });
    for (const q of ["", "?page=lain"]) {
      const res = await api("GET", `/saved-views${q}`, { cookie: me.cookie });
      expect(res.status, q).toBe(400);
    }
  });

  it("PATCH body kosong atau nama tidak valid -> 400", async () => {
    const me = await createTestActor({ role: "staff" });
    const view = await createOk(me, "Valid");
    for (const body of [{}, { name: "" }, { name: "x".repeat(61) }]) {
      const res = await api("PATCH", `/saved-views/${view.id}`, {
        cookie: me.cookie,
        body,
      });
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("tanpa login dibalas 401 untuk semua method", async () => {
    const calls: Array<[string, string, unknown?]> = [
      ["GET", "/saved-views?page=funnel"],
      ["POST", "/saved-views", { page: "funnel", name: "A", state: STATE }],
      ["PATCH", "/saved-views/x", { name: "B" }],
      ["DELETE", "/saved-views/x"],
    ];
    for (const [method, path, body] of calls) {
      const res = await api(method, path, { body });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });
});
