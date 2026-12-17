// Lampiran deal (migrasi 0030): unggah, daftar, unduh, hapus ke R2 sungguhan
// (binding ATTACHMENTS dari miniflare), validasi isi, izin, dan isolasi tim.
import { env, exports } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  MAX_ATTACHMENTS_PER_PROJECT,
} from "../../shared/attachments";
import { TENANT_HEADER } from "../../shared/tenant";
import type { ProjectAttachmentView, ProjectView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, ORIGIN, readJson } from "../helpers/api";
import { PDF_BYTES, uploadAttachment } from "../helpers/attachment-api";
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

type Listing = { items: ProjectAttachmentView[] };

const text = (value: string) => new TextEncoder().encode(value);
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

async function errorOf(response: Response): Promise<ErrorBody["error"]> {
  return (await readJson<ErrorBody>(response)).error;
}

async function list(actor: TestActor, projectId: string): Promise<Listing> {
  const response = await api("GET", `/projects/${projectId}/attachments`, {
    cookie: actor.cookie,
  });
  expect(response.status).toBe(200);
  return readJson<Listing>(response);
}

async function upload(
  actor: TestActor,
  projectId: string,
  name = "penawaran.pdf",
  bytes: Uint8Array = PDF_BYTES,
): Promise<ProjectAttachmentView> {
  const response = await uploadAttachment(projectId, {
    cookie: actor.cookie,
    name,
    bytes,
  });
  expect(response.status).toBe(201);
  return readJson<ProjectAttachmentView>(response);
}

function download(actor: TestActor | null, projectId: string, id: string) {
  return api("GET", `/projects/${projectId}/attachments/${id}/download`, {
    cookie: actor?.cookie,
  });
}

function remove(actor: TestActor, projectId: string, id: string) {
  return api("DELETE", `/projects/${projectId}/attachments/${id}`, {
    cookie: actor.cookie,
  });
}

async function rowOf(id: string) {
  const [row] = await getDb(env)
    .select()
    .from(schema.projectAttachments)
    .where(eq(schema.projectAttachments.id, id));
  return row;
}

async function expectFileError(response: Response) {
  expect(response.status).toBe(400);
  const error = await errorOf(response);
  expect(error.code).toBe("validation");
  expect(error.fields).toHaveProperty("file");
}

/** Isi baris lampiran langsung ke DB (batas variabel D1: sisipkan per 10 baris). */
async function seedRows(
  projectId: string,
  uploaderId: string,
  count: number,
  deletedAt: number | null,
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => crypto.randomUUID());
  const db = getDb(env);
  for (let i = 0; i < ids.length; i += 10) {
    await db.insert(schema.projectAttachments).values(
      ids.slice(i, i + 10).map((id) => ({
        id,
        projectId,
        uploaderPersonnelId: uploaderId,
        fileName: "isi.pdf",
        contentType: "application/pdf",
        size: 10,
        storageKey: `projects/${projectId}/${id}`,
        createdAt: Date.now(),
        deletedAt,
      })),
    );
  }
  return ids;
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

describe("POST /api/projects/:id/attachments", () => {
  it("owner mengunggah PDF (201) dengan metadata lengkap dan key R2 buatan server", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    expect(view.file_name).toBe("penawaran.pdf");
    expect(view.content_type).toBe("application/pdf");
    expect(view.size).toBe(PDF_BYTES.byteLength);
    expect(view.uploader).toEqual({
      id: staff.actor.personnelId,
      full_name: staff.actor.fullName,
    });
    expect(view.can_delete).toBe(true);
    expect(view.created_at).toBeGreaterThan(0);

    const row = await rowOf(view.id);
    expect(row?.storageKey).toBe(`projects/${projectId}/${view.id}`);
    expect(row?.deletedAt).toBeNull();
    expect(
      await env.ATTACHMENTS.head(`projects/${projectId}/${view.id}`),
    ).not.toBeNull();
  });

  it("manager atasan dan admin yang bisa melihat deal boleh mengunggah", async () => {
    const { manager, admin, projectId } = await buildDeal();
    expect((await upload(manager, projectId)).uploader.id).toBe(
      manager.actor.personnelId,
    );
    expect((await upload(admin, projectId)).uploader.id).toBe(
      admin.actor.personnelId,
    );
  });

  it("menerima tiap tipe allowlist dengan mime dari allowlist", async () => {
    const { staff, projectId } = await buildDeal();
    const samples: [string, Uint8Array][] = [
      ["a.pdf", PDF_BYTES],
      ["a.docx", ZIP],
      ["a.xlsx", ZIP],
      ["a.pptx", ZIP],
      ["a.png", PNG],
      ["a.jpg", JPEG],
      ["a.jpeg", JPEG],
      ["a.csv", text("a,b\n1,2")],
      ["a.txt", text("catatan")],
      ["UPPER.PDF", PDF_BYTES],
    ];
    for (const [name, bytes] of samples) {
      const view = await upload(staff, projectId, name, bytes);
      const ext = name
        .split(".")
        .pop()
        ?.toLowerCase() as keyof typeof ATTACHMENT_TYPES;
      expect(view.content_type, name).toBe(ATTACHMENT_TYPES[ext].mime);
    }
  });

  it("nama dengan path traversal dibersihkan dan tidak pernah jadi key R2", async () => {
    const { staff, projectId } = await buildDeal();
    for (const name of [
      "../../evil.pdf",
      "..\\..\\evil.pdf",
      "/etc/evil.pdf",
    ]) {
      const view = await upload(staff, projectId, name);
      expect(view.file_name, name).toBe("evil.pdf");
      const row = await rowOf(view.id);
      expect(row?.storageKey).toBe(`projects/${projectId}/${view.id}`);
      expect(row?.storageKey).not.toContain("evil");
    }
    const keys = await env.ATTACHMENTS.list({ prefix: "projects/" });
    expect(keys.objects.some((o) => o.key.includes("evil"))).toBe(false);
  });

  it("karakter terlarang di nama diganti _ dan nama panjang dipotong ke 120", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId, "a|b<c>d.pdf");
    expect(view.file_name).toBe("a_b_c_d.pdf");
    const long = await upload(staff, projectId, `${"n".repeat(300)}.pdf`);
    expect(long.file_name).toHaveLength(120);
    expect(long.file_name.endsWith(".pdf")).toBe(true);
  });

  it("tanpa field file 400 dengan fields.file", async () => {
    const { staff, projectId } = await buildDeal();
    await expectFileError(
      await uploadAttachment(projectId, {
        cookie: staff.cookie,
        omitFile: true,
      }),
    );
  });

  it("ekstensi di luar allowlist 400", async () => {
    const { staff, projectId } = await buildDeal();
    for (const name of [
      "malware.exe",
      "halaman.html",
      "gambar.svg",
      "tanpa-ekstensi",
      "ganda.pdf.exe",
      ".pdf.sh",
    ]) {
      await expectFileError(
        await uploadAttachment(projectId, {
          cookie: staff.cookie,
          name,
          bytes: PDF_BYTES,
        }),
      );
    }
    expect((await list(staff, projectId)).items).toHaveLength(0);
  });

  it("nama tanpa titik yang kebetulan sama dengan ekstensi ('pdf') 400", async () => {
    const { staff, projectId } = await buildDeal();
    await expectFileError(
      await uploadAttachment(projectId, {
        cookie: staff.cookie,
        name: "pdf",
        bytes: PDF_BYTES,
      }),
    );
  });

  it("ekstensi yang cocok dengan properti prototype (constructor) 400, bukan 500", async () => {
    const { staff, projectId } = await buildDeal();
    for (const name of ["x.constructor", "x.toString", "x.__proto__"]) {
      const response = await uploadAttachment(projectId, {
        cookie: staff.cookie,
        name,
        bytes: text("isi"),
      });
      expect(response.status, name).toBe(400);
    }
    expect((await list(staff, projectId)).items).toHaveLength(0);
  });

  it("file kosong 400", async () => {
    const { staff, projectId } = await buildDeal();
    await expectFileError(
      await uploadAttachment(projectId, {
        cookie: staff.cookie,
        bytes: new Uint8Array(0),
      }),
    );
  });

  it("tepat 10 MB lolos; 10 MB + 1 byte 400", async () => {
    const { staff, projectId } = await buildDeal();
    const make = (size: number) => {
      const bytes = new Uint8Array(size);
      bytes.set(PDF_BYTES);
      return bytes;
    };
    const ok = await upload(
      staff,
      projectId,
      "besar.pdf",
      make(ATTACHMENT_MAX_BYTES),
    );
    expect(ok.size).toBe(ATTACHMENT_MAX_BYTES);

    await expectFileError(
      await uploadAttachment(projectId, {
        cookie: staff.cookie,
        name: "kelebihan.pdf",
        bytes: make(ATTACHMENT_MAX_BYTES + 1),
      }),
    );
    expect((await list(staff, projectId)).items).toHaveLength(1);
  });

  it("body jelas melebihi batas ditolak lebih awal lewat content-length", async () => {
    const { staff, projectId } = await buildDeal();
    const bytes = new Uint8Array(ATTACHMENT_MAX_BYTES + 256 * 1024);
    bytes.set(PDF_BYTES);
    const response = await uploadAttachment(projectId, {
      cookie: staff.cookie,
      name: "raksasa.pdf",
      bytes,
    });
    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.fields).toHaveProperty("file");
    expect(error.message).toContain("10 MB");
    expect((await list(staff, projectId)).items).toHaveLength(0);
  });

  it("isi tidak cocok dengan tipenya 400 dan tidak meninggalkan objek R2", async () => {
    const { staff, projectId } = await buildDeal();
    const before = (
      await env.ATTACHMENTS.list({ prefix: `projects/${projectId}/` })
    ).objects.length;
    const mismatches: [string, Uint8Array][] = [
      ["x.pdf", text("ini cuma teks biasa")],
      ["x.pdf", text("%PDF")],
      ["x.docx", PDF_BYTES],
      ["x.xlsx", text("a,b,c")],
      ["x.png", JPEG],
      ["x.jpg", PNG],
      ["x.txt", new Uint8Array([0x61, 0x00, 0x62])],
      ["x.csv", new Uint8Array([0x00, 0x01, 0x02])],
    ];
    for (const [name, bytes] of mismatches) {
      await expectFileError(
        await uploadAttachment(projectId, {
          cookie: staff.cookie,
          name,
          bytes,
        }),
      );
    }
    expect((await list(staff, projectId)).items).toHaveLength(0);
    const after = (
      await env.ATTACHMENTS.list({ prefix: `projects/${projectId}/` })
    ).objects.length;
    expect(after).toBe(before);
  });

  it("deal sudah berisi 50 lampiran 409; setelah satu dihapus bisa unggah lagi", async () => {
    const { staff, projectId } = await buildDeal();
    const ids = await seedRows(
      projectId,
      staff.actor.personnelId,
      MAX_ATTACHMENTS_PER_PROJECT,
      null,
    );
    const full = await uploadAttachment(projectId, { cookie: staff.cookie });
    expect(full.status).toBe(409);
    expect((await errorOf(full)).code).toBe("conflict");
    expect((await list(staff, projectId)).items).toHaveLength(
      MAX_ATTACHMENTS_PER_PROJECT,
    );

    expect((await remove(staff, projectId, ids[0] ?? "")).status).toBe(200);
    expect(
      (await uploadAttachment(projectId, { cookie: staff.cookie })).status,
    ).toBe(201);
  });

  it("lampiran yang sudah dihapus tidak dihitung ke batas 50", async () => {
    const { staff, projectId } = await buildDeal();
    await seedRows(
      projectId,
      staff.actor.personnelId,
      MAX_ATTACHMENTS_PER_PROJECT,
      Date.now(),
    );
    expect(
      (await uploadAttachment(projectId, { cookie: staff.cookie })).status,
    ).toBe(201);
  });

  it("tanpa login 401", async () => {
    const { projectId } = await buildDeal();
    expect((await uploadAttachment(projectId)).status).toBe(401);
    expect(
      (await api("GET", `/projects/${projectId}/attachments`)).status,
    ).toBe(401);
  });

  it("project tidak ada atau sudah dihapus 404", async () => {
    const { staff, projectId } = await buildDeal();
    expect(
      (await uploadAttachment("prj_tidak_ada", { cookie: staff.cookie }))
        .status,
    ).toBe(404);
    const del = await api("DELETE", `/projects/${projectId}`, {
      cookie: staff.cookie,
    });
    expect(del.status).toBeLessThan(300);
    expect(
      (await uploadAttachment(projectId, { cookie: staff.cookie })).status,
    ).toBe(404);
  });

  it("menulis audit project_attachment create", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId, "audit.pdf");
    const rows = await auditRowsFor("project_attachment", view.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe("create");
    expect(rows[0]?.actorPersonnelId).toBe(staff.actor.personnelId);
    expect(JSON.parse(rows[0]?.changesJson ?? "{}")).toMatchObject({
      after: {
        project_id: projectId,
        file_name: "audit.pdf",
        size: PDF_BYTES.byteLength,
        content_type: "application/pdf",
      },
    });
  });
});

describe("GET /api/projects/:id/attachments", () => {
  it("kosong lalu berisi lampiran urut dari yang terbaru, dengan can_delete per actor", async () => {
    const { staff, manager, admin, projectId } = await buildDeal();
    expect((await list(staff, projectId)).items).toEqual([]);

    const first = await upload(staff, projectId, "pertama.pdf");
    await tick();
    const second = await upload(manager, projectId, "kedua.pdf");

    const asStaff = (await list(staff, projectId)).items;
    expect(asStaff.map((a) => a.id)).toEqual([second.id, first.id]);
    expect(asStaff.map((a) => a.can_delete)).toEqual([false, true]);

    const asManager = (await list(manager, projectId)).items;
    expect(asManager.map((a) => a.can_delete)).toEqual([true, false]);

    const asAdmin = (await list(admin, projectId)).items;
    expect(asAdmin.map((a) => a.can_delete)).toEqual([true, true]);
    expect(asAdmin[0]?.uploader.full_name).toBe(manager.actor.fullName);
  });

  it("lampiran terhapus tidak muncul di daftar", async () => {
    const { staff, projectId } = await buildDeal();
    const keep = await upload(staff, projectId, "tetap.pdf");
    const gone = await upload(staff, projectId, "hilang.pdf");
    expect((await remove(staff, projectId, gone.id)).status).toBe(200);
    expect((await list(staff, projectId)).items.map((a) => a.id)).toEqual([
      keep.id,
    ]);
  });

  it("lampiran project lain tidak ikut terdaftar", async () => {
    const { staff, projectId } = await buildDeal();
    const { project: other } = await createOwnedProject({ actor: staff });
    await upload(staff, other.id, "lain.pdf");
    expect((await list(staff, projectId)).items).toEqual([]);
  });

  it("staff lain di luar jangkauan 404 untuk daftar, unggah, unduh, dan hapus", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    const stranger = await createTestActor({ role: "staff" });
    const get = await api("GET", `/projects/${projectId}/attachments`, {
      cookie: stranger.cookie,
    });
    expect(get.status).toBe(404);
    expect(
      (await uploadAttachment(projectId, { cookie: stranger.cookie })).status,
    ).toBe(404);
    expect((await download(stranger, projectId, view.id)).status).toBe(404);
    expect((await remove(stranger, projectId, view.id)).status).toBe(404);
    expect(
      await env.ATTACHMENTS.head(`projects/${projectId}/${view.id}`),
    ).not.toBeNull();
  });
});

describe("GET /api/projects/:id/attachments/:attachmentId/download", () => {
  it("round trip R2: byte identik dan header unduhan aman", async () => {
    const { staff, manager, projectId } = await buildDeal();
    const bytes = new Uint8Array(4096);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) % 256;
    bytes.set(PDF_BYTES);
    const view = await upload(staff, projectId, "kontrak.pdf", bytes);

    for (const actor of [staff, manager]) {
      const response = await download(actor, projectId, view.id);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/pdf");
      expect(response.headers.get("content-length")).toBe(String(bytes.length));
      expect(response.headers.get("content-disposition")).toBe(
        `attachment; filename="kontrak.pdf"; filename*=UTF-8''kontrak.pdf`,
      );
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("content-security-policy")).toContain(
        "sandbox",
      );
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    }
  });

  it("objek di R2 tersimpan dengan bytes dan contentType yang sama", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId, "tabel.xlsx", ZIP);
    const object = await env.ATTACHMENTS.get(
      `projects/${projectId}/${view.id}`,
    );
    expect(object?.httpMetadata?.contentType).toBe(ATTACHMENT_TYPES.xlsx.mime);
    expect(
      new Uint8Array((await object?.arrayBuffer()) ?? new ArrayBuffer(0)),
    ).toEqual(ZIP);
  });

  it("nama unicode: filename ASCII aman + filename* UTF-8 ter-encode", async () => {
    const { staff, projectId } = await buildDeal();
    const name = "Penawaran Ünïcode 日本 <v2>.pdf";
    const view = await upload(staff, projectId, name);
    expect(view.file_name).toBe("Penawaran Ünïcode 日本 _v2_.pdf");

    const response = await download(staff, projectId, view.id);
    expect(response.status).toBe(200);
    const header = response.headers.get("content-disposition") ?? "";
    expect(header).toContain('attachment; filename="');
    expect(header).toContain(
      `filename*=UTF-8''${encodeURIComponent(view.file_name)}`,
    );
    const ascii = /filename="([^"]*)"/.exec(header)?.[1] ?? "";
    expect(ascii).toMatch(/^[\x20-\x7e]+$/);
    expect(ascii).not.toContain('"');
    expect(ascii).toBe("Penawaran _n_code __ _v2_.pdf");
  });

  it("path traversal: header memuat nama bersih saja", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId, "../../evil.pdf");
    const response = await download(staff, projectId, view.id);
    const header = response.headers.get("content-disposition") ?? "";
    expect(header).toBe(
      `attachment; filename="evil.pdf"; filename*=UTF-8''evil.pdf`,
    );
  });

  it("Content-Type berasal dari allowlist, bukan dari nama atau klien", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId, "gambar.png", PNG);
    const response = await download(staff, projectId, view.id);
    expect(response.headers.get("content-type")).toBe("image/png");
  });

  it("owner divisi lain yang tidak bergabung 404; lampiran project lain 404; id tidak ada 404", async () => {
    const { staff, projectId } = await buildDeal();
    const { project: other } = await createOwnedProject({ actor: staff });
    const view = await upload(staff, projectId);
    const onOther = await upload(staff, other.id);

    expect((await download(staff, other.id, view.id)).status).toBe(404);
    expect((await download(staff, projectId, onOther.id)).status).toBe(404);
    expect((await download(staff, projectId, "att_tidak_ada")).status).toBe(
      404,
    );
  });

  it("lampiran terhapus 404", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    expect((await remove(staff, projectId, view.id)).status).toBe(200);
    expect((await download(staff, projectId, view.id)).status).toBe(404);
  });

  it("baris ada tapi objek R2 hilang 404", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    await env.ATTACHMENTS.delete(`projects/${projectId}/${view.id}`);
    const response = await download(staff, projectId, view.id);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not_found");
  });

  it("tanpa login 401", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    expect((await download(null, projectId, view.id)).status).toBe(401);
  });
});

describe("DELETE /api/projects/:id/attachments/:attachmentId", () => {
  it("pengunggah menghapus: baris soft delete dan objek R2 hilang", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    const key = `projects/${projectId}/${view.id}`;
    expect(await env.ATTACHMENTS.head(key)).not.toBeNull();

    const response = await remove(staff, projectId, view.id);
    expect(response.status).toBe(200);
    expect(await readJson<{ id: string }>(response)).toEqual({ id: view.id });

    expect(await env.ATTACHMENTS.head(key)).toBeNull();
    expect(await env.ATTACHMENTS.get(key)).toBeNull();
    expect((await rowOf(view.id))?.deletedAt).not.toBeNull();
    expect((await list(staff, projectId)).items).toEqual([]);
  });

  it("admin boleh menghapus lampiran orang lain", async () => {
    const { staff, admin, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    expect((await remove(admin, projectId, view.id)).status).toBe(200);
    expect(
      await env.ATTACHMENTS.head(`projects/${projectId}/${view.id}`),
    ).toBeNull();
  });

  it("manager (bukan admin) dan non-pengunggah lain 403; data dan objek utuh", async () => {
    const { staff, manager, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    const response = await remove(manager, projectId, view.id);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("forbidden");

    const byManager = await upload(manager, projectId, "manager.pdf");
    expect((await remove(staff, projectId, byManager.id)).status).toBe(403);

    expect((await list(staff, projectId)).items).toHaveLength(2);
    expect(
      await env.ATTACHMENTS.head(`projects/${projectId}/${view.id}`),
    ).not.toBeNull();
    expect((await rowOf(view.id))?.deletedAt).toBeNull();
  });

  it("hapus dua kali 404; lampiran project lain 404; id tidak ada 404", async () => {
    const { staff, projectId } = await buildDeal();
    const { project: other } = await createOwnedProject({ actor: staff });
    const onOther = await upload(staff, other.id);
    expect((await remove(staff, projectId, onOther.id)).status).toBe(404);
    expect(
      await env.ATTACHMENTS.head(`projects/${other.id}/${onOther.id}`),
    ).not.toBeNull();

    const view = await upload(staff, projectId);
    expect((await remove(staff, projectId, view.id)).status).toBe(200);
    expect((await remove(staff, projectId, view.id)).status).toBe(404);
    expect((await remove(staff, projectId, "att_tidak_ada")).status).toBe(404);
  });

  it("menulis audit project_attachment delete dengan snapshot", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId, "snapshot.pdf");
    await remove(staff, projectId, view.id);
    const rows = (await auditRowsFor("project_attachment", view.id)).filter(
      (row) => row.action === "delete",
    );
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]?.changesJson ?? "{}")).toMatchObject({
      snapshot: {
        project_id: projectId,
        file_name: "snapshot.pdf",
        size: PDF_BYTES.byteLength,
        uploader_id: staff.actor.personnelId,
      },
    });
  });

  it("tanpa login 401", async () => {
    const { staff, projectId } = await buildDeal();
    const view = await upload(staff, projectId);
    const response = await api(
      "DELETE",
      `/projects/${projectId}/attachments/${view.id}`,
    );
    expect(response.status).toBe(401);
  });
});

describe("lampiran di deal bersama dan antar tim", () => {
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

  it("owner divisi yang bergabung bisa daftar, unggah, dan unduh; anggota divisi itu di luar jangkauan 404", async () => {
    const { tps, ps, projectId } = await sharedDeal();
    const fromTps = await upload(tps.owner, projectId, "dari-tps.pdf");
    await tick();
    const fromPs = await upload(ps.owner, projectId, "dari-ps.pdf");

    const seenByPs = (await list(ps.owner, projectId)).items;
    expect(seenByPs.map((a) => a.id)).toEqual([fromPs.id, fromTps.id]);
    expect(seenByPs.map((a) => a.can_delete)).toEqual([true, false]);
    expect((await list(tps.owner, projectId)).items).toHaveLength(2);

    const file = await download(ps.owner, projectId, fromTps.id);
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF_BYTES);

    expect(
      (await uploadAttachment(projectId, { cookie: ps.other.cookie })).status,
    ).toBe(404);
    expect((await download(ps.other, projectId, fromTps.id)).status).toBe(404);
  });

  it("owner PS tidak bisa menghapus lampiran owner TPS (403)", async () => {
    const { tps, ps, projectId } = await sharedDeal();
    const view = await upload(tps.owner, projectId);
    expect((await remove(ps.owner, projectId, view.id)).status).toBe(403);
    expect((await remove(tps.owner, projectId, view.id)).status).toBe(200);
  });

  it("setelah divisi PS melepas deal, owner PS tidak lagi melihat lampiran (404)", async () => {
    const { tps, ps, projectId } = await sharedDeal();
    const view = await upload(tps.owner, projectId);
    const leave = await api("POST", `/projects/${projectId}/leave`, {
      cookie: ps.owner.cookie,
      body: { tenant_id: ps.tenantId },
    });
    expect(leave.status).toBe(201);
    const get = await api("GET", `/projects/${projectId}/attachments`, {
      cookie: ps.owner.cookie,
    });
    expect(get.status).toBe(404);
    expect((await download(ps.owner, projectId, view.id)).status).toBe(404);
  });

  it("actor tim lain 404 untuk semua operasi, dan data serta objek R2 tidak berubah", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const own = await upload(b.staff1, b.projectId, "milik-b.pdf");
    const key = `projects/${b.projectId}/${own.id}`;
    const scope = {
      cookie: a.staff1.cookie,
      headers: { [TENANT_HEADER]: a.tenantId },
    };

    const base = `/projects/${b.projectId}/attachments`;
    expect((await api("GET", base, scope)).status).toBe(404);
    expect((await uploadAttachment(b.projectId, scope)).status).toBe(404);
    expect((await api("GET", `${base}/${own.id}/download`, scope)).status).toBe(
      404,
    );
    expect((await api("DELETE", `${base}/${own.id}`, scope)).status).toBe(404);
    // Lampiran B lewat URL project A juga 404.
    const viaA = `/projects/${a.projectId}/attachments/${own.id}`;
    expect((await api("GET", `${viaA}/download`, scope)).status).toBe(404);
    expect((await api("DELETE", viaA, scope)).status).toBe(404);

    expect((await list(b.staff1, b.projectId)).items.map((x) => x.id)).toEqual([
      own.id,
    ]);
    expect(await env.ATTACHMENTS.head(key)).not.toBeNull();
    expect((await rowOf(own.id))?.deletedAt).toBeNull();
  });
});

async function objectCount(projectId: string): Promise<number> {
  const listing = await env.ATTACHMENTS.list({
    prefix: `projects/${projectId}/`,
  });
  return listing.objects.length;
}

async function attachmentAuditCount(actorId: string): Promise<number> {
  const rows = await getDb(env)
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.entity, "project_attachment"),
        eq(schema.auditLog.actorPersonnelId, actorId),
      ),
    );
  return rows.length;
}

async function activeRowCount(projectId: string): Promise<number> {
  const rows = await getDb(env)
    .select({
      id: schema.projectAttachments.id,
      d: schema.projectAttachments.deletedAt,
    })
    .from(schema.projectAttachments)
    .where(eq(schema.projectAttachments.projectId, projectId));
  return rows.filter((row) => row.d === null).length;
}

const OVER_LIMIT = ATTACHMENT_MAX_BYTES + 256 * 1024;

function oversizedBytes(): Uint8Array {
  const bytes = new Uint8Array(OVER_LIMIT);
  bytes.set(PDF_BYTES);
  return bytes;
}

/** Multipart mentah lewat ReadableStream, tanpa Content-Length (chunked). */
function chunkedUpload(projectId: string, cookie: string, totalBytes: number) {
  const boundary = "----tesbatas";
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="stream.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${boundary}--\r\n`);
  const chunk = new Uint8Array(64 * 1024);
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent === 0) {
        controller.enqueue(head);
        controller.enqueue(PDF_BYTES);
        sent = PDF_BYTES.byteLength;
        return;
      }
      if (sent < totalBytes) {
        controller.enqueue(chunk);
        sent += chunk.byteLength;
        return;
      }
      controller.enqueue(tail);
      controller.close();
    },
  });
  return exports.default.fetch(
    new Request(`${ORIGIN}/api/projects/${projectId}/attachments`, {
      method: "POST",
      headers: {
        cookie,
        origin: ORIGIN,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      body: stream,
      // @ts-expect-error duplex wajib untuk body stream, belum ada di tipe Request.
      duplex: "half",
    }),
  );
}

describe("batas body dan urutan akses unggahan", () => {
  it("project tim lain + body melebihi batas dibalas 404, bukan 400", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const scope = {
      cookie: a.staff1.cookie,
      headers: { [TENANT_HEADER]: a.tenantId },
    };
    const response = await uploadAttachment(b.projectId, {
      ...scope,
      name: "raksasa.pdf",
      bytes: oversizedBytes(),
    });
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not_found");
  });

  it("project tidak terlihat (staff asing) + body melebihi batas 404", async () => {
    const { projectId } = await buildDeal();
    const stranger = await createTestActor({ role: "staff" });
    const response = await uploadAttachment(projectId, {
      cookie: stranger.cookie,
      bytes: oversizedBytes(),
    });
    expect(response.status).toBe(404);
  });

  it("project terlihat + body melebihi batas 400 dengan fields.file dan pesan 10 MB", async () => {
    const { staff, projectId } = await buildDeal();
    const response = await uploadAttachment(projectId, {
      cookie: staff.cookie,
      bytes: oversizedBytes(),
    });
    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error.code).toBe("validation");
    expect(error.fields).toEqual({ file: "Ukuran file maksimal 10 MB." });
    expect(await objectCount(projectId)).toBe(0);
  });

  it("tanpa login + body melebihi batas tetap 401", async () => {
    const { projectId } = await buildDeal();
    const response = await uploadAttachment(projectId, {
      bytes: oversizedBytes(),
    });
    expect(response.status).toBe(401);
  });

  it("body stream tanpa Content-Length yang melebihi batas 400 fields.file", async () => {
    const { staff, projectId } = await buildDeal();
    const response = await chunkedUpload(
      projectId,
      staff.cookie,
      ATTACHMENT_MAX_BYTES + 512 * 1024,
    );
    expect(response.status).toBe(400);
    expect((await errorOf(response)).fields).toEqual({
      file: "Ukuran file maksimal 10 MB.",
    });
    expect(await objectCount(projectId)).toBe(0);
    expect(await activeRowCount(projectId)).toBe(0);
  });

  it("body stream tanpa Content-Length yang kecil tetap diterima (201)", async () => {
    const { staff, projectId } = await buildDeal();
    const response = await chunkedUpload(projectId, staff.cookie, 1024);
    expect(response.status).toBe(201);
    expect((await readJson<ProjectAttachmentView>(response)).file_name).toBe(
      "stream.pdf",
    );
  });
});

describe("batas 50 lampiran per deal (atomik di INSERT)", () => {
  it("deal penuh 409: tanpa objek R2 baru dan tanpa baris audit baru", async () => {
    const { staff, projectId } = await buildDeal();
    await seedRows(
      projectId,
      staff.actor.personnelId,
      MAX_ATTACHMENTS_PER_PROJECT,
      null,
    );
    const objectsBefore = await objectCount(projectId);
    const auditBefore = await attachmentAuditCount(staff.actor.personnelId);

    const response = await uploadAttachment(projectId, {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("conflict");

    expect(await objectCount(projectId)).toBe(objectsBefore);
    expect(await attachmentAuditCount(staff.actor.personnelId)).toBe(
      auditBefore,
    );
    expect(await activeRowCount(projectId)).toBe(MAX_ATTACHMENTS_PER_PROJECT);
  });

  it("baris terhapus tidak dihitung: 49 aktif + 10 terhapus masih bisa unggah satu", async () => {
    const { staff, projectId } = await buildDeal();
    await seedRows(projectId, staff.actor.personnelId, 49, null);
    await seedRows(projectId, staff.actor.personnelId, 10, Date.now());
    const response = await uploadAttachment(projectId, {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(201);
    expect(await activeRowCount(projectId)).toBe(50);
    expect(
      (await uploadAttachment(projectId, { cookie: staff.cookie })).status,
    ).toBe(409);
  });

  it("unggahan bersamaan di 49 baris: paling banyak satu berhasil, total 50, tanpa objek yatim", async () => {
    const { staff, projectId } = await buildDeal();
    await seedRows(projectId, staff.actor.personnelId, 49, null);
    const auditBefore = await attachmentAuditCount(staff.actor.personnelId);

    const responses = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        uploadAttachment(projectId, {
          cookie: staff.cookie,
          name: `paralel-${i}.pdf`,
        }),
      ),
    );
    const statuses = responses.map((r) => r.status).sort();
    const created = statuses.filter((s) => s === 201).length;
    expect(created).toBe(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(3);

    expect(await activeRowCount(projectId)).toBe(50);
    // Baris seed tidak punya objek R2, jadi hanya unggahan sukses yang ada.
    expect(await objectCount(projectId)).toBe(1);
    expect(await attachmentAuditCount(staff.actor.personnelId)).toBe(
      auditBefore + 1,
    );
  });

  it("ukuran tersimpan = ukuran file dan objek R2 berisi seluruh byte", async () => {
    const { staff, projectId } = await buildDeal();
    const bytes = new Uint8Array(300 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7) % 256;
    bytes.set(PDF_BYTES);
    const view = await upload(staff, projectId, "ukuran.pdf", bytes);
    expect(view.size).toBe(bytes.length);
    expect((await rowOf(view.id))?.size).toBe(bytes.length);
    const object = await env.ATTACHMENTS.get(
      `projects/${projectId}/${view.id}`,
    );
    expect(object?.size).toBe(bytes.length);
    expect(
      new Uint8Array((await object?.arrayBuffer()) ?? new ArrayBuffer(0)),
    ).toEqual(bytes);
  });

  it("magic hanya dari 16 byte awal: PDF valid dengan isi biner panjang lolos", async () => {
    const { staff, projectId } = await buildDeal();
    const bytes = new Uint8Array(64 * 1024).fill(0);
    bytes.set(PDF_BYTES);
    expect((await upload(staff, projectId, "biner.pdf", bytes)).size).toBe(
      bytes.length,
    );
  });
});
