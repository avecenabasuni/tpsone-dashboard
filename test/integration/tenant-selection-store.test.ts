// Pilihan_Tenant tersimpan: PUT /api/me/tenant-selection dan pembacaannya lewat
// GET /api/me (Req 9.3, 9.4, 9.5, 3.4). Kasus anti bocor (Tenant B -> 403) ada
// di tenant-isolation.test.ts.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_HEADER } from "../../shared/tenant";
import type { MeResponse } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  deactivateMembership,
  insertTenant,
  setTenantStatus,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function putSelection(actor: TestActor, tenantIds: unknown) {
  return api("PUT", "/me/tenant-selection", {
    cookie: actor.cookie,
    body: { tenant_ids: tenantIds },
  });
}

async function selectedOf(
  actor: TestActor,
  headers?: Record<string, string>,
): Promise<string[]> {
  const response = await api("GET", "/me", { cookie: actor.cookie, headers });
  expect(response.status).toBe(200);
  return (await readJson<MeResponse>(response)).tenants.selected;
}

async function twoTenantManager() {
  const x = await insertTenant();
  const y = await insertTenant();
  const manager = await createTestActor({
    role: "manager",
    memberships: [{ tenantId: x }, { tenantId: y }],
  });
  return { x, y, manager };
}

describe("PUT /api/me/tenant-selection", () => {
  it("menyimpan pilihan, lalu GET /api/me dan rute data memakainya", async () => {
    const { x, y, manager } = await twoTenantManager();
    // Tanpa pilihan tersimpan: semua Tenant_Akses (Req 9.5).
    expect([...(await selectedOf(manager))].sort()).toEqual([x, y].sort());

    const response = await putSelection(manager, [y]);
    expect(response.status).toBe(200);
    expect(await readJson<{ selected: string[] }>(response)).toEqual({
      selected: [y],
    });
    expect(await selectedOf(manager)).toEqual([y]);

    // Rute /api/me tidak membaca header, jadi pilihan basi tidak membuatnya 403.
    expect(await selectedOf(manager, { [TENANT_HEADER]: x })).toEqual([y]);
    expect(
      await selectedOf(manager, { [TENANT_HEADER]: "tnt_tak_ada" }),
    ).toEqual([y]);

    // Rute data tanpa header memakai pilihan tersimpan.
    const list = await api("GET", "/products", { cookie: manager.cookie });
    expect(list.status).toBe(200);
  });

  it("mengganti pilihan lama sepenuhnya dan membuang duplikat", async () => {
    const { x, y, manager } = await twoTenantManager();
    expect((await putSelection(manager, [x])).status).toBe(200);
    const response = await putSelection(manager, [y, y, x]);
    expect(response.status).toBe(200);
    expect((await readJson<{ selected: string[] }>(response)).selected).toEqual(
      [y, x],
    );

    const rows = await getDb(env)
      .select({ tenantId: schema.personnelTenantSelections.tenantId })
      .from(schema.personnelTenantSelections)
      .where(
        eq(
          schema.personnelTenantSelections.personnelId,
          manager.actor.personnelId,
        ),
      );
    expect(rows.map((r) => r.tenantId).sort()).toEqual([x, y].sort());
    expect([...(await selectedOf(manager))].sort()).toEqual([x, y].sort());
  });

  it("Tenant di luar akses dibalas 403 dan pilihan lama tidak berubah", async () => {
    const { x, y, manager } = await twoTenantManager();
    const other = await insertTenant();
    expect((await putSelection(manager, [x])).status).toBe(200);

    for (const ids of [[other], [x, other], [y, other]]) {
      const response = await putSelection(manager, ids);
      expect(response.status).toBe(403);
      expect((await readJson<ErrorBody>(response)).error.code).toBe(
        "forbidden",
      );
    }
    expect(await selectedOf(manager)).toEqual([x]);
  });

  it("body tidak valid dibalas 400", async () => {
    const { manager } = await twoTenantManager();
    for (const ids of [[], [""], "tnt", [1], undefined]) {
      expect((await putSelection(manager, ids)).status).toBe(400);
    }
    const tooMany = Array.from({ length: 101 }, (_, i) => `tnt_${i}`);
    expect((await putSelection(manager, tooMany)).status).toBe(400);
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("PUT", "/me/tenant-selection", {
      body: { tenant_ids: ["tnt_x"] },
    });
    expect(response.status).toBe(401);
  });

  it("Tenant yang dikeluarkan dari akses dibuang saat dibaca", async () => {
    const { x, y, manager } = await twoTenantManager();
    expect((await putSelection(manager, [x, y])).status).toBe(200);

    await deactivateMembership(manager.actor.personnelId, y);
    expect(await selectedOf(manager)).toEqual([x]);

    // Tenant diarsip juga keluar dari akses (Req 16.2).
    const { x: x2, y: y2, manager: m2 } = await twoTenantManager();
    expect((await putSelection(m2, [x2, y2])).status).toBe(200);
    await setTenantStatus(x2, "archived");
    expect(await selectedOf(m2)).toEqual([y2]);
  });

  it("pilihan kosong setelah dibersihkan memakai semua akses", async () => {
    const { x, y, manager } = await twoTenantManager();
    expect((await putSelection(manager, [y])).status).toBe(200);

    await deactivateMembership(manager.actor.personnelId, y);
    expect(await selectedOf(manager)).toEqual([x]);

    // Bersih dari pilihan basi: baris tersimpan tetap, tetapi tidak dipakai.
    await setTenantStatus(x, "archived");
    const response = await api("GET", "/me", { cookie: manager.cookie });
    expect(response.status).toBe(200);
    expect((await readJson<MeResponse>(response)).tenants.selected).toEqual([]);
  });

  it("menyimpan 60 Tenant sekaligus (dipecah per 100 parameter)", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const ids: string[] = [];
    for (let i = 0; i < 60; i += 1) ids.push(await insertTenant());

    const response = await putSelection(admin, ids);
    expect(response.status).toBe(200);
    expect([...(await selectedOf(admin))].sort()).toEqual([...ids].sort());
    const rows = await getDb(env)
      .select()
      .from(schema.personnelTenantSelections)
      .where(
        eq(
          schema.personnelTenantSelections.personnelId,
          admin.actor.personnelId,
        ),
      );
    expect(rows).toHaveLength(60);
  });
});
