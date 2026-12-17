// Komentar deal (migrasi 0029): CRUD, izin penulis/admin, visibilitas deal
// bersama, validasi isi dan mention, serta jejak audit.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  COMMENT_MAX,
  isCommentText,
  MAX_MENTIONS,
  mentionIds,
} from "../../shared/schemas/project-comment";
import { TENANT_HEADER } from "../../shared/tenant";
import type { ProjectCommentView, ProjectView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  createCustomerFor,
  createOwnedProject,
  createSalesFor,
} from "../helpers/project-fixtures";
import {
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import {
  buildTwoTenantFixture,
  insertTenant,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

type Listing = { items: ProjectCommentView[] };

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function post(actor: TestActor | null, projectId: string, body: unknown) {
  return api("POST", `/projects/${projectId}/comments`, {
    cookie: actor?.cookie,
    body: { body },
  });
}

function patch(
  actor: TestActor,
  projectId: string,
  commentId: string,
  body: unknown,
) {
  return api("PATCH", `/projects/${projectId}/comments/${commentId}`, {
    cookie: actor.cookie,
    body: { body },
  });
}

function remove(actor: TestActor, projectId: string, commentId: string) {
  return api("DELETE", `/projects/${projectId}/comments/${commentId}`, {
    cookie: actor.cookie,
  });
}

async function list(actor: TestActor, projectId: string): Promise<Listing> {
  const response = await api("GET", `/projects/${projectId}/comments`, {
    cookie: actor.cookie,
  });
  expect(response.status).toBe(200);
  return readJson<Listing>(response);
}

async function create(
  actor: TestActor,
  projectId: string,
  body: string,
): Promise<ProjectCommentView> {
  const response = await post(actor, projectId, body);
  expect(response.status).toBe(201);
  return readJson<ProjectCommentView>(response);
}

async function errorOf(response: Response): Promise<ErrorBody["error"]> {
  return (await readJson<ErrorBody>(response)).error;
}

/** Project milik staff, dengan manager atasannya dan seorang admin. */
async function buildDeal() {
  const manager = await createTestActor({ role: "manager" });
  const staff = await createTestActor({
    role: "staff",
    supervisorId: manager.actor.personnelId,
  });
  const admin = await createTestActor({ role: "manager", isAdmin: true });
  const { project } = await createOwnedProject({ actor: staff });
  return { manager, staff, admin, projectId: project.id };
}

describe("skema komentar (fungsi murni)", () => {
  it("isCommentText menolak kontrol, zero-width, dan pemisah baris unicode", () => {
    expect(isCommentText("Halo\nDunia\t\r\nok")).toBe(true);
    expect(isCommentText("Halo \u{1F44D} dunia")).toBe(true);
    expect(isCommentText("a\u0000b")).toBe(false);
    expect(isCommentText("a\u0007b")).toBe(false);
    expect(isCommentText("a\u007fb")).toBe(false);
    expect(isCommentText("a\u200Bb")).toBe(false);
    expect(isCommentText("a\u2028b")).toBe(false);
    expect(isCommentText("a\u2029b")).toBe(false);
    expect(isCommentText("a\u202Eb")).toBe(false);
  });

  it("mentionIds mengambil ID unik sesuai urutan muncul", () => {
    expect(mentionIds("tidak ada")).toEqual([]);
    expect(mentionIds("@{a1} lalu @{b-2} dan @{a1} lagi @{c_3}")).toEqual([
      "a1",
      "b-2",
      "c_3",
    ]);
    expect(mentionIds("@{} @{bad id} @nama")).toEqual([]);
  });
});

describe("POST /api/projects/:id/comments", () => {
  it("owner membuat komentar (201) dengan author, flag, dan teks ter-trim", async () => {
    const { staff, projectId } = await buildDeal();
    const response = await post(staff, projectId, "  Customer minta demo  ");
    expect(response.status).toBe(201);
    const view = await readJson<ProjectCommentView>(response);
    expect(view.body).toBe("Customer minta demo");
    expect(view.author.id).toBe(staff.actor.personnelId);
    expect(view.author.full_name).toBe(staff.actor.fullName);
    expect(view.mentions).toEqual([]);
    expect(view.edited).toBe(false);
    expect(view.can_edit).toBe(true);
    expect(view.can_delete).toBe(true);
    expect(view.created_at).toBeGreaterThan(0);
  });

  it("manager atasan dan admin yang bisa melihat deal juga boleh berkomentar", async () => {
    const { manager, admin, projectId } = await buildDeal();
    expect((await create(manager, projectId, "Dari manager")).author.id).toBe(
      manager.actor.personnelId,
    );
    expect((await create(admin, projectId, "Dari admin")).author.id).toBe(
      admin.actor.personnelId,
    );
  });

  it("mention personnel aktif disimpan dan dibalas dengan nama lengkap", async () => {
    const { staff, manager, projectId } = await buildDeal();
    const text = `Tolong cek @{${manager.actor.personnelId}} dan @{${staff.actor.personnelId}}`;
    const view = await create(staff, projectId, text);
    expect(view.body).toBe(text);
    expect(view.mentions).toEqual([
      { id: manager.actor.personnelId, full_name: manager.actor.fullName },
      { id: staff.actor.personnelId, full_name: staff.actor.fullName },
    ]);
    const [row] = await getDb(env)
      .select()
      .from(schema.projectComments)
      .where(eq(schema.projectComments.id, view.id));
    expect(JSON.parse(row?.mentionsJson ?? "[]")).toEqual([
      manager.actor.personnelId,
      staff.actor.personnelId,
    ]);
  });

  it("mention yang sama berulang dihitung satu", async () => {
    const { staff, manager, projectId } = await buildDeal();
    const token = `@{${manager.actor.personnelId}}`;
    const view = await create(staff, projectId, `${token} ${token} ${token}`);
    expect(view.mentions).toHaveLength(1);
  });

  it("mention ID yang tidak ada atau personnel nonaktif dibalas 400 dengan fields.body", async () => {
    const { staff, projectId } = await buildDeal();
    const resigned = await createTestActor({ role: "staff", active: false });

    for (const id of ["tidak-ada-id", resigned.actor.personnelId]) {
      const response = await post(staff, projectId, `Halo @{${id}}`);
      expect(response.status).toBe(400);
      const error = await errorOf(response);
      expect(error.code).toBe("validation");
      expect(error.fields).toHaveProperty("body");
    }
    expect((await list(staff, projectId)).items).toHaveLength(0);
  });

  it("tepat MAX_MENTIONS lolos, lebih dari itu 400", async () => {
    const { staff, projectId } = await buildDeal();
    const people = await Promise.all(
      Array.from({ length: MAX_MENTIONS + 1 }, () =>
        createTestActor({ role: "staff" }),
      ),
    );
    const tokens = people.map((p) => `@{${p.actor.personnelId}}`);

    const ok = await post(
      staff,
      projectId,
      tokens.slice(0, MAX_MENTIONS).join(" "),
    );
    expect(ok.status).toBe(201);
    expect((await readJson<ProjectCommentView>(ok)).mentions).toHaveLength(
      MAX_MENTIONS,
    );

    const tooMany = await post(staff, projectId, tokens.join(" "));
    expect(tooMany.status).toBe(400);
    expect((await errorOf(tooMany)).fields).toHaveProperty("body");
  });

  it("validasi isi: kosong, spasi saja, 2001 karakter, zero-width, kontrol, dan bukan string", async () => {
    const { staff, projectId } = await buildDeal();
    const invalid: unknown[] = [
      "",
      "   \n\t  ",
      "x".repeat(COMMENT_MAX + 1),
      "halo\u200Bdunia",
      "halo\u2028dunia",
      "halo\u0000dunia",
      123,
      null,
    ];
    for (const body of invalid) {
      const response = await post(staff, projectId, body);
      expect(response.status, JSON.stringify(body)?.slice(0, 40)).toBe(400);
      expect((await errorOf(response)).code).toBe("validation");
    }
    const missing = await api("POST", `/projects/${projectId}/comments`, {
      cookie: staff.cookie,
      body: {},
    });
    expect(missing.status).toBe(400);
    expect((await list(staff, projectId)).items).toHaveLength(0);
  });

  it("tepat 2000 karakter, baris baru, dan tab diterima", async () => {
    const { staff, projectId } = await buildDeal();
    expect((await post(staff, projectId, "x".repeat(COMMENT_MAX))).status).toBe(
      201,
    );
    const multiline = await create(staff, projectId, "baris 1\n\tbaris 2");
    expect(multiline.body).toBe("baris 1\n\tbaris 2");
  });

  it("tanpa login 401", async () => {
    const { projectId } = await buildDeal();
    expect((await post(null, projectId, "Halo")).status).toBe(401);
    const get = await api("GET", `/projects/${projectId}/comments`);
    expect(get.status).toBe(401);
  });

  it("project tidak ada atau sudah dihapus 404", async () => {
    const { staff, projectId } = await buildDeal();
    expect((await post(staff, "prj_tidak_ada", "Halo")).status).toBe(404);
    const del = await api("DELETE", `/projects/${projectId}`, {
      cookie: staff.cookie,
    });
    expect(del.status).toBeLessThan(300);
    expect((await post(staff, projectId, "Halo")).status).toBe(404);
  });

  it("menulis audit project_comment create", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await create(staff, projectId, "Audit ini");
    const rows = await auditRowsFor("project_comment", view.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe("create");
    expect(rows[0]?.actorPersonnelId).toBe(staff.actor.personnelId);
    expect(JSON.parse(rows[0]?.changesJson ?? "{}")).toMatchObject({
      after: { project_id: projectId, body: "Audit ini", mentions: [] },
    });
  });
});

describe("GET /api/projects/:id/comments", () => {
  it("kosong lalu berisi komentar urut dari yang lama ke baru, dengan flag per actor", async () => {
    const { staff, manager, admin, projectId } = await buildDeal();
    expect((await list(staff, projectId)).items).toEqual([]);

    const first = await create(staff, projectId, "Pertama");
    await tick();
    const second = await create(manager, projectId, "Kedua");

    const asStaff = (await list(staff, projectId)).items;
    expect(asStaff.map((c) => c.id)).toEqual([first.id, second.id]);
    expect(asStaff.map((c) => [c.can_edit, c.can_delete])).toEqual([
      [true, true],
      [false, false],
    ]);

    const asManager = (await list(manager, projectId)).items;
    expect(asManager.map((c) => [c.can_edit, c.can_delete])).toEqual([
      [false, false],
      [true, true],
    ]);

    const asAdmin = (await list(admin, projectId)).items;
    expect(asAdmin.map((c) => [c.can_edit, c.can_delete])).toEqual([
      [false, true],
      [false, true],
    ]);
  });

  it("nama mention tetap ter-resolve di daftar", async () => {
    const { staff, manager, projectId } = await buildDeal();
    await create(staff, projectId, `Cek @{${manager.actor.personnelId}}`);
    const [item] = (await list(staff, projectId)).items;
    expect(item?.mentions).toEqual([
      { id: manager.actor.personnelId, full_name: manager.actor.fullName },
    ]);
  });

  it("staff lain di tim yang sama tapi di luar jangkauan 404", async () => {
    const { projectId } = await buildDeal();
    const stranger = await createTestActor({ role: "staff" });
    const response = await api("GET", `/projects/${projectId}/comments`, {
      cookie: stranger.cookie,
    });
    expect(response.status).toBe(404);
    expect((await post(stranger, projectId, "Intip")).status).toBe(404);
  });
});

describe("PATCH /api/projects/:id/comments/:commentId", () => {
  it("penulis mengubah isi dan mention; edited menjadi true", async () => {
    const { staff, manager, projectId } = await buildDeal();
    const original = await create(staff, projectId, "Awal");
    expect(original.edited).toBe(false);
    await tick();

    const response = await patch(
      staff,
      projectId,
      original.id,
      `Revisi @{${manager.actor.personnelId}}`,
    );
    expect(response.status).toBe(200);
    const view = await readJson<ProjectCommentView>(response);
    expect(view.id).toBe(original.id);
    expect(view.body).toBe(`Revisi @{${manager.actor.personnelId}}`);
    expect(view.edited).toBe(true);
    expect(view.mentions.map((m) => m.id)).toEqual([manager.actor.personnelId]);
    expect(view.created_at).toBe(original.created_at);

    const [listed] = (await list(staff, projectId)).items;
    expect(listed?.edited).toBe(true);
    expect(listed?.body).toBe(view.body);
  });

  it("edited true walau perubahan terjadi di milidetik yang sama dengan pembuatan", async () => {
    const { staff, projectId } = await buildDeal();
    const original = await create(staff, projectId, "Awal");
    const response = await patch(staff, projectId, original.id, "Sesudah");
    expect(response.status).toBe(200);
    expect((await readJson<ProjectCommentView>(response)).edited).toBe(true);
  });

  it("bukan penulis 403, termasuk admin dan manager; isi tidak berubah", async () => {
    const { staff, manager, admin, projectId } = await buildDeal();
    const original = await create(staff, projectId, "Punya staff");
    for (const actor of [manager, admin]) {
      const response = await patch(actor, projectId, original.id, "Ditimpa");
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("forbidden");
    }
    expect((await list(staff, projectId)).items[0]?.body).toBe("Punya staff");
  });

  it("validasi isi dan mention berlaku juga saat edit (400)", async () => {
    const { staff, projectId } = await buildDeal();
    const original = await create(staff, projectId, "Awal");
    for (const body of ["", "   ", "a\u200Bb", "x".repeat(COMMENT_MAX + 1)]) {
      expect((await patch(staff, projectId, original.id, body)).status).toBe(
        400,
      );
    }
    const bad = await patch(staff, projectId, original.id, "Hai @{nope}");
    expect(bad.status).toBe(400);
    expect((await errorOf(bad)).fields).toHaveProperty("body");
    expect((await list(staff, projectId)).items[0]?.body).toBe("Awal");
  });

  it("komentar milik project lain 404; komentar tidak ada 404; terhapus 404", async () => {
    const { staff, projectId } = await buildDeal();
    const { project: other } = await createOwnedProject({ actor: staff });
    const onOther = await create(staff, other.id, "Di project lain");

    expect((await patch(staff, projectId, onOther.id, "Silang")).status).toBe(
      404,
    );
    expect((await patch(staff, projectId, "cmt_tidak_ada", "x")).status).toBe(
      404,
    );

    const mine = await create(staff, projectId, "Akan dihapus");
    expect((await remove(staff, projectId, mine.id)).status).toBe(200);
    expect((await patch(staff, projectId, mine.id, "Hidup lagi")).status).toBe(
      404,
    );
  });

  it("menulis audit project_comment update dengan before/after", async () => {
    const { staff, projectId } = await buildDeal();
    const original = await create(staff, projectId, "Awal");
    await patch(staff, projectId, original.id, "Akhir");
    const rows = (await auditRowsFor("project_comment", original.id)).filter(
      (row) => row.action === "update",
    );
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]?.changesJson ?? "{}")).toMatchObject({
      before: { body: "Awal" },
      after: { body: "Akhir" },
      project_id: projectId,
    });
  });

  it("tanpa login 401", async () => {
    const { staff, projectId } = await buildDeal();
    const original = await create(staff, projectId, "Awal");
    const response = await api(
      "PATCH",
      `/projects/${projectId}/comments/${original.id}`,
      { body: { body: "x" } },
    );
    expect(response.status).toBe(401);
  });
});

describe("DELETE /api/projects/:id/comments/:commentId", () => {
  it("penulis menghapus; komentar hilang dari daftar tapi barisnya soft delete", async () => {
    const { staff, projectId } = await buildDeal();
    const comment = await create(staff, projectId, "Hapus aku");
    const response = await remove(staff, projectId, comment.id);
    expect(response.status).toBe(200);
    expect(await readJson<{ id: string }>(response)).toEqual({
      id: comment.id,
    });
    expect((await list(staff, projectId)).items).toEqual([]);
    const [row] = await getDb(env)
      .select()
      .from(schema.projectComments)
      .where(eq(schema.projectComments.id, comment.id));
    expect(row?.deletedAt).not.toBeNull();
  });

  it("admin boleh menghapus komentar orang lain", async () => {
    const { staff, admin, projectId } = await buildDeal();
    const comment = await create(staff, projectId, "Dihapus admin");
    expect((await remove(admin, projectId, comment.id)).status).toBe(200);
    expect((await list(staff, projectId)).items).toEqual([]);
  });

  it("manager (bukan admin) dan non-penulis lain 403", async () => {
    const { staff, manager, projectId } = await buildDeal();
    const comment = await create(staff, projectId, "Punya staff");
    const response = await remove(manager, projectId, comment.id);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("forbidden");

    const byManager = await create(manager, projectId, "Punya manager");
    expect((await remove(staff, projectId, byManager.id)).status).toBe(403);
    expect((await list(staff, projectId)).items).toHaveLength(2);
  });

  it("hapus dua kali 404; komentar project lain 404", async () => {
    const { staff, projectId } = await buildDeal();
    const { project: other } = await createOwnedProject({ actor: staff });
    const onOther = await create(staff, other.id, "Di project lain");
    expect((await remove(staff, projectId, onOther.id)).status).toBe(404);

    const comment = await create(staff, projectId, "Sekali saja");
    expect((await remove(staff, projectId, comment.id)).status).toBe(200);
    expect((await remove(staff, projectId, comment.id)).status).toBe(404);
  });

  it("menulis audit project_comment delete dengan snapshot", async () => {
    const { staff, projectId } = await buildDeal();
    const comment = await create(staff, projectId, "Snapshot");
    await remove(staff, projectId, comment.id);
    const rows = (await auditRowsFor("project_comment", comment.id)).filter(
      (row) => row.action === "delete",
    );
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]?.changesJson ?? "{}")).toMatchObject({
      snapshot: {
        project_id: projectId,
        author_id: staff.actor.personnelId,
        body: "Snapshot",
      },
    });
  });

  it("tanpa login 401", async () => {
    const { staff, projectId } = await buildDeal();
    const comment = await create(staff, projectId, "x");
    const response = await api(
      "DELETE",
      `/projects/${projectId}/comments/${comment.id}`,
    );
    expect(response.status).toBe(401);
  });
});

describe("komentar di deal bersama dan antar tim", () => {
  async function makeSide(division: "tps" | "ps", productName: string) {
    const tenantId = await insertTenant();
    await getDb(env)
      .update(schema.tenants)
      .set({ division })
      .where(eq(schema.tenants.id, tenantId));
    const memberships = [{ tenantId }];
    const owner = await createTestActor({ role: "staff", memberships });
    const other = await createTestActor({ role: "staff", memberships });
    const productId = await insertProduct({ tenantId, name: productName });
    await assignProducts(owner.actor.personnelId, [productId], tenantId);
    return { tenantId, owner, other, productId };
  }

  async function sharedDeal() {
    const tps = await makeSide("tps", "Fortinet");
    const ps = await makeSide("ps", "fortinet");
    const customerId = await createCustomerFor(
      tps.owner,
      `Customer ${crypto.randomUUID().slice(0, 8)}`,
    );
    const open = async (side: typeof tps) =>
      api("POST", "/projects", {
        cookie: side.owner.cookie,
        body: {
          customer_id: customerId,
          product_ids: [side.productId],
          sales_person_id: await createSalesFor(side.owner),
        },
      });
    const created = await open(tps);
    expect(created.status).toBe(201);
    const origin = await readJson<ProjectView>(created);
    expect((await open(ps)).status).toBe(200);
    return { tps, ps, projectId: origin.id };
  }

  it("owner divisi yang bergabung bisa membaca dan menulis; anggota divisi itu di luar jangkauan 404", async () => {
    const { tps, ps, projectId } = await sharedDeal();

    const fromTps = await create(tps.owner, projectId, "Dari TPS");
    await tick();
    const fromPs = await create(ps.owner, projectId, "Dari PS");

    const seenByPs = (await list(ps.owner, projectId)).items;
    expect(seenByPs.map((c) => c.id)).toEqual([fromTps.id, fromPs.id]);
    expect(seenByPs.map((c) => c.can_edit)).toEqual([false, true]);
    expect((await list(tps.owner, projectId)).items).toHaveLength(2);

    expect((await post(ps.other, projectId, "Intip")).status).toBe(404);
    expect(
      (
        await api("GET", `/projects/${projectId}/comments`, {
          cookie: ps.other.cookie,
        })
      ).status,
    ).toBe(404);
  });

  it("owner PS tidak bisa mengubah atau menghapus komentar owner TPS (403)", async () => {
    const { tps, ps, projectId } = await sharedDeal();
    const comment = await create(tps.owner, projectId, "Punya TPS");
    expect((await patch(ps.owner, projectId, comment.id, "x")).status).toBe(
      403,
    );
    expect((await remove(ps.owner, projectId, comment.id)).status).toBe(403);
  });

  it("setelah divisi PS melepas deal, owner PS tidak lagi melihat komentarnya (404)", async () => {
    const { tps, ps, projectId } = await sharedDeal();
    await create(tps.owner, projectId, "Sebelum lepas");
    const leave = await api("POST", `/projects/${projectId}/leave`, {
      cookie: ps.owner.cookie,
      body: { tenant_id: ps.tenantId },
    });
    expect(leave.status).toBe(201);
    const response = await api("GET", `/projects/${projectId}/comments`, {
      cookie: ps.owner.cookie,
    });
    expect(response.status).toBe(404);
    expect((await list(tps.owner, projectId)).items).toHaveLength(1);
  });

  it("actor tim lain tanpa baris divisi 404 untuk semua operasi, dan data tidak berubah", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const own = await create(b.staff1, b.projectId, "Milik B");

    const get = await api("GET", `/projects/${b.projectId}/comments`, {
      cookie: a.staff1.cookie,
      headers: { [TENANT_HEADER]: a.tenantId },
    });
    expect(get.status).toBe(404);
    expect((await post(a.staff1, b.projectId, "Intip")).status).toBe(404);
    expect((await patch(a.staff1, b.projectId, own.id, "x")).status).toBe(404);
    expect((await remove(a.staff1, b.projectId, own.id)).status).toBe(404);
    expect((await patch(a.staff1, a.projectId, own.id, "x")).status).toBe(404);
    expect((await remove(a.staff1, a.projectId, own.id)).status).toBe(404);

    const after = await list(b.staff1, b.projectId);
    expect(after.items.map((c) => c.body)).toEqual(["Milik B"]);
  });
});

describe("mention dibatasi jangkauan actor", () => {
  async function outsider() {
    const tenantId = await insertTenant();
    return createTestActor({ role: "staff", memberships: [{ tenantId }] });
  }

  it("staff menyebut personnel dari tim yang tidak bisa diaksesnya 400 dengan fields.body", async () => {
    const { staff, projectId } = await buildDeal();
    const stranger = await outsider();
    const response = await post(
      staff,
      projectId,
      `Halo @{${stranger.actor.personnelId}}`,
    );
    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.code).toBe("validation");
    expect(error.fields).toHaveProperty("body");
    expect((await list(staff, projectId)).items).toHaveLength(0);
  });

  it("satu mention di luar jangkauan menggagalkan seluruh komentar, juga saat edit", async () => {
    const { staff, manager, projectId } = await buildDeal();
    const stranger = await outsider();
    const mixed = `@{${manager.actor.personnelId}} @{${stranger.actor.personnelId}}`;
    expect((await post(staff, projectId, mixed)).status).toBe(400);

    const ok = await create(staff, projectId, "Awal");
    const edit = await patch(staff, projectId, ok.id, mixed);
    expect(edit.status).toBe(400);
    expect((await errorOf(edit)).fields).toHaveProperty("body");
  });

  it("non-admin menyebut admin global 400", async () => {
    const { staff, manager, admin, projectId } = await buildDeal();
    for (const actor of [staff, manager]) {
      const response = await post(
        actor,
        projectId,
        `Cc @{${admin.actor.personnelId}}`,
      );
      expect(response.status).toBe(400);
      expect((await errorOf(response)).fields).toHaveProperty("body");
    }
  });

  it("admin menyebut anggota tim mana pun yang bisa diaksesnya", async () => {
    const { admin, projectId } = await buildDeal();
    const stranger = await outsider();
    const view = await create(
      admin,
      projectId,
      `Halo @{${stranger.actor.personnelId}}`,
    );
    expect(view.mentions).toEqual([
      { id: stranger.actor.personnelId, full_name: stranger.actor.fullName },
    ]);
  });

  it("rekan satu tim dengan actor tetap boleh disebut", async () => {
    const { staff, projectId } = await buildDeal();
    const peer = await createTestActor({ role: "staff" });
    const view = await create(
      staff,
      projectId,
      `Cek @{${peer.actor.personnelId}}`,
    );
    expect(view.mentions.map((m) => m.id)).toEqual([peer.actor.personnelId]);
  });
});
