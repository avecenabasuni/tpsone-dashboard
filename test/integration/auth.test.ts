import { env, exports } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID, FIRST_TENANT_NAME } from "../../shared/tenant";
import type { MeResponse, TenantRole } from "../../shared/types";
import type { AppEnv } from "../../worker/app-env";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import { onError } from "../../worker/middleware/error";
import { requestId } from "../../worker/middleware/request-id";
import { withSession } from "../../worker/middleware/session";
import {
  canAddProduct,
  canCreateInTenant,
  canManageProducts,
  canManageTenantRecords,
  canManageUsers,
} from "../../worker/policy";
import {
  createTestActor,
  setPersonnelActive,
} from "../helpers/create-test-actor";

type ErrorBody = { error: { code: string; message: string } };

const ORIGIN = "https://example.com";

// Memuat Better Auth pertama kali di runtime test butuh beberapa detik. Dimuat
// sekali di sini (modul dipakai bersama Worker karena satu isolate), dengan
// timeout khusus hook ini, bukan timeout global.
beforeAll(async () => {
  await Promise.all([
    import("../../worker/auth"),
    import("better-auth/plugins"),
  ]);
}, 30_000);

function getMe(cookie?: string) {
  return exports.default.fetch(`${ORIGIN}/api/me`, {
    headers: cookie ? { cookie } : {},
  });
}

describe("GET /api/me dengan session sah", () => {
  it("membalas 200 berisi actor dan flag izin staff", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await getMe(staff.cookie);

    expect(response.status).toBe(200);
    const body = (await response.json()) as MeResponse;
    expect(body.actor).toEqual({
      personnelId: staff.actor.personnelId,
      email: staff.actor.email,
      fullName: staff.actor.fullName,
      shortName: staff.actor.shortName,
      role: "staff",
      isAdmin: false,
    });
    expect(body.org).toEqual({ subordinate_ids: [] });
    expect(body.permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: false,
      manageDivisions: false,
      manageTeamRecords: false,
      mergeMasterData: false,
      manageSuggestions: false,
      manageAiProviders: false,
      // Field baru multi-tenant (Req 4.8, 5.7). Field lama tidak berubah nilainya.
      manageTenants: false,
      manageActivityTypes: false,
    });
  });

  it("memisahkan role admin dari role manager tanpa bawahan", async () => {
    const admin = await createTestActor({ role: "admin", isAdmin: true });
    const manager = await createTestActor({ role: "manager" });

    const adminBody = (await (await getMe(admin.cookie)).json()) as MeResponse;
    const managerBody = (await (
      await getMe(manager.cookie)
    ).json()) as MeResponse;

    expect(adminBody.actor).toMatchObject({ role: "admin", isAdmin: true });
    expect(adminBody.permissions).toEqual({
      manageUsers: true,
      manageSettings: true,
      manageProducts: true,
      manageDivisions: true,
      manageTeamRecords: true,
      mergeMasterData: true,
      manageSuggestions: true,
      manageAiProviders: true,
      manageTenants: true,
      manageActivityTypes: true,
    });
    expect(managerBody.actor).toMatchObject({
      role: "manager",
      isAdmin: false,
    });
    expect(managerBody.permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: true,
      manageDivisions: false,
      manageTeamRecords: false,
      mergeMasterData: false,
      manageSuggestions: false,
      manageAiProviders: false,
      manageTenants: false,
      manageActivityTypes: false,
    });
  });

  it("mengembalikan Tenant_Akses TPS 1 dengan peran dan flag per Tenant (Req 4.8)", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const tenantAdmin = await createTestActor({
      role: "staff",
      memberships: [{ tenantId: FIRST_TENANT_ID, isTenantAdmin: true }],
    });

    const cases = [
      { actor: staff, role: "member", records: false, create: true },
      { actor: manager, role: "member", records: true, create: true },
      // Admin_Global ber-role staff tetap Anggota satu Tenant (Req 4.10).
      { actor: admin, role: "member", records: true, create: true },
      { actor: tenantAdmin, role: "tenant_admin", records: true, create: true },
    ] as const;

    for (const c of cases) {
      const body = (await (await getMe(c.actor.cookie)).json()) as MeResponse;
      const roleOf = c.role as TenantRole;
      expect(body.tenants).toEqual({
        access: [
          {
            id: FIRST_TENANT_ID,
            name: FIRST_TENANT_NAME,
            division: "tps",
            role: c.role,
            manage_records: c.records,
            manage_products: c.records,
            add_products: true,
            can_create: c.create,
          },
        ],
        selected: [FIRST_TENANT_ID],
      });
      // Flag per Tenant sama dengan fungsi policy untuk peran actor.
      const [entry] = body.tenants.access;
      expect(entry?.manage_records).toBe(
        canManageTenantRecords(c.actor.actor, roleOf),
      );
      expect(entry?.manage_products).toBe(
        canManageProducts(c.actor.actor, roleOf),
      );
      expect(entry?.can_create).toBe(canCreateInTenant(c.actor.actor, roleOf));
      expect(entry?.add_products).toBe(canAddProduct(c.actor.actor, roleOf));
    }
  });

  it("personnel tanpa Tenant_Akses: access dan selected kosong", async () => {
    const lonely = await createTestActor({ role: "manager", memberships: [] });

    const response = await getMe(lonely.cookie);

    expect(response.status).toBe(200);
    const body = (await response.json()) as MeResponse;
    expect(body.tenants).toEqual({ access: [], selected: [] });
    expect(body.permissions.manageTeamRecords).toBe(false);
    expect(body.permissions.manageProducts).toBe(false);
  });

  it("manager dengan bawahan: manageTeamRecords true dan org memuat id bawahan", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });

    const body = (await (await getMe(manager.cookie)).json()) as MeResponse;

    expect(body.permissions.manageTeamRecords).toBe(true);
    expect(body.org).toEqual({ subordinate_ids: [staff.actor.personnelId] });
  });

  it("tidak membocorkan user id internal atau token", async () => {
    const staff = await createTestActor();

    const text = await (await getMe(staff.cookie)).text();

    expect(text).not.toContain(staff.actor.userId);
    expect(text).not.toContain(staff.sessionToken);
  });
});

describe("request tanpa session valid dibalas 401", () => {
  it("tanpa cookie", async () => {
    const response = await getMe();

    expect(response.status).toBe(401);
    expect(((await response.json()) as ErrorBody).error.code).toBe(
      "unauthorized",
    );
  });

  it("cookie dengan tanda tangan yang diubah", async () => {
    const staff = await createTestActor();

    const response = await getMe(`${staff.cookie}x`);

    expect(response.status).toBe(401);
  });

  it("session sudah dihapus di server (logout)", async () => {
    const staff = await createTestActor();
    expect((await getMe(staff.cookie)).status).toBe(200);

    await getDb(env)
      .delete(schema.session)
      .where(eq(schema.session.id, staff.sessionId));

    expect((await getMe(staff.cookie)).status).toBe(401);
  });

  it("session sudah kedaluwarsa", async () => {
    const staff = await createTestActor();
    await getDb(env)
      .update(schema.session)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.session.id, staff.sessionId));

    expect((await getMe(staff.cookie)).status).toBe(401);
  });

  it("session sah tetapi user belum tertaut ke personnel", async () => {
    const staff = await createTestActor();
    await getDb(env)
      .update(schema.personnel)
      .set({ userId: null })
      .where(eq(schema.personnel.id, staff.actor.personnelId));

    const response = await getMe(staff.cookie);

    expect(response.status).toBe(401);
    expect(((await response.json()) as ErrorBody).error.message).toContain(
      "belum terdaftar",
    );
  });
});

describe("personnel dinonaktifkan (Requirement 1.7)", () => {
  it("session lama ditolak 401 begitu personnel dinonaktifkan", async () => {
    const staff = await createTestActor();
    expect((await getMe(staff.cookie)).status).toBe(200);

    await setPersonnelActive(staff, false);

    const response = await getMe(staff.cookie);
    expect(response.status).toBe(401);
    const body = (await response.json()) as ErrorBody;
    expect(body.error.code).toBe("unauthorized");
    expect(body.error.message).toContain("dinonaktifkan");
  });

  it("diterima kembali setelah personnel diaktifkan lagi", async () => {
    const staff = await createTestActor({ active: false });
    expect((await getMe(staff.cookie)).status).toBe(401);

    await setPersonnelActive(staff, true);

    expect((await getMe(staff.cookie)).status).toBe(200);
  });
});

// Belum ada endpoint admin di Worker (muncul di Task 3). Agar jalur 403 tetap
// teruji tanpa menambah route produksi, app mini ini memakai middleware dan
// error handler produksi yang asli (`withSession`, `canManageUsers`, `onError`),
// hanya route-nya yang khusus test. Test 403 untuk endpoint admin sungguhan
// ditambahkan bersama endpointnya di task terkait.
describe("aksi admin oleh non-admin dibalas 403 (Requirement 2.3)", () => {
  const probe = new Hono<AppEnv>()
    .use("*", requestId)
    .onError(onError)
    .use("*", withSession)
    .post("/admin-action", (c) => {
      if (!canManageUsers(c.var.actor)) {
        throw new AppError(
          "forbidden",
          "Hanya admin yang boleh melakukan ini.",
        );
      }
      return c.json({ ok: true });
    });

  const callAdminAction = (cookie?: string) =>
    probe.fetch(
      new Request(`${ORIGIN}/admin-action`, {
        method: "POST",
        headers: cookie ? { cookie } : {},
      }),
      env,
    );

  it("staff dan manager non-admin ditolak 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });

    for (const person of [staff, manager]) {
      const response = await callAdminAction(person.cookie);
      expect(response.status).toBe(403);
      expect(((await response.json()) as ErrorBody).error.code).toBe(
        "forbidden",
      );
    }
  });

  it("admin diizinkan", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await callAdminAction(admin.cookie);

    expect(response.status).toBe(200);
  });

  it("tanpa session dibalas 401, bukan 403", async () => {
    const response = await callAdminAction();

    expect(response.status).toBe(401);
  });
});
