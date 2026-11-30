// Kolom Tim (multi-tenant task 28.3): project dan aktivitas membawa `tenant`
// supaya tabel bisa menampilkan kolom Tim saat Pilihan_Tenant > 1 (Req 8.10).
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_HEADER } from "../../shared/tenant";
import type {
  ActivityListResponse,
  ProjectView,
  TenantRef,
} from "../../shared/types";
import { api, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import { buildTenantSide, insertTenant } from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

describe("view project dan aktivitas membawa Tenant", () => {
  it("setiap project dan aktivitas memuat tenant {id, name} milik barisnya", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const suffix = crypto.randomUUID().slice(0, 8);
    const alfa = await buildTenantSide(
      await insertTenant({ name: `Alfa ${suffix}` }),
    );
    const bravo = await buildTenantSide(
      await insertTenant({ name: `Bravo ${suffix}` }),
    );
    const headers = { [TENANT_HEADER]: `${alfa.tenantId},${bravo.tenantId}` };
    const expected = new Map<string, TenantRef>([
      [alfa.tenantId, { id: alfa.tenantId, name: `Alfa ${suffix}` }],
      [bravo.tenantId, { id: bravo.tenantId, name: `Bravo ${suffix}` }],
    ]);

    const projectsRes = await api("GET", "/projects?page_size=100", {
      cookie: admin.cookie,
      headers,
    });
    expect(projectsRes.status).toBe(200);
    const projects = await readJson<{ items: ProjectView[] }>(projectsRes);
    for (const [side, tenant] of [
      [alfa, expected.get(alfa.tenantId)],
      [bravo, expected.get(bravo.tenantId)],
    ] as const) {
      expect(
        projects.items.find((p) => p.id === side.projectId)?.tenant,
      ).toEqual(tenant);
    }

    const activitiesRes = await api("GET", "/activities", {
      cookie: admin.cookie,
      headers,
    });
    expect(activitiesRes.status).toBe(200);
    const activities = await readJson<ActivityListResponse>(activitiesRes);
    for (const [side, tenant] of [
      [alfa, expected.get(alfa.tenantId)],
      [bravo, expected.get(bravo.tenantId)],
    ] as const) {
      expect(
        activities.items.find((a) => a.id === side.activityId)?.tenant,
      ).toEqual(tenant);
    }
  });
});
