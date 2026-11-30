import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { normalizeName } from "../../shared/normalize";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type {
  ActivityTypeView,
  FindOrCreateResult,
  MeResponse,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import { allAuditRows, auditRowsFor } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const SEED_IDS = [
  "call",
  "demo",
  "email",
  "extra_miles",
  "meeting",
  "other",
  "out_of_scope",
  "poc",
  "presentation",
];

describe("seed activity_types (migrasi 0016)", () => {
  it("memuat tipe lama dan tipe baru dengan normalized_name yang sesuai normalizeName", async () => {
    const rows = await getDb(env).select().from(schema.activityTypes);

    expect(rows.map((row) => row.id).sort()).toEqual(SEED_IDS);
    for (const row of rows) {
      expect(row.normalizedName).toBe(normalizeName(row.name));
    }
  });
});

describe("GET /api/activity-types", () => {
  it("tanpa kata kunci mengembalikan semua tipe urut nama", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("GET", "/activity-types", {
      cookie: staff.cookie,
    });

    expect(response.status).toBe(200);
    const names = (await readJson<ActivityTypeView[]>(response)).map(
      (type) => type.name,
    );
    expect(names).toContain("Extra Miles");
    expect(names).toContain("Out of Scope");
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("kata kunci mencari di nama yang dinormalisasi", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("GET", "/activity-types?q=SCOPE", {
      cookie: staff.cookie,
    });

    expect(
      (await readJson<ActivityTypeView[]>(response)).map((t) => t.id),
    ).toEqual(["out_of_scope"]);
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("GET", "/activity-types");
    expect(response.status).toBe(401);
  });
});

describe("POST /api/activity-types (find-or-create)", () => {
  // Sejak multi-tenant task 25 hanya Admin_Global yang menambah tipe (Req
  // 5.6). Staff → 403 diuji di describe "tambah tipe aktivitas hanya
  // Admin_Global".
  it("admin membuat tipe baru (201) dan tercatat di audit", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/activity-types", {
      cookie: admin.cookie,
      body: { name: "  Workshop Internal " },
    });

    expect(response.status).toBe(201);
    const { item, created } =
      await readJson<FindOrCreateResult<ActivityTypeView>>(response);
    expect(created).toBe(true);
    expect(item).toMatchObject({
      name: "Workshop Internal",
      normalized_name: "workshop internal",
    });
    const audit = await auditRowsFor("activity_type", item.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "create" });
  });

  it("admin: nama yang sama setelah dinormalisasi memakai tipe lama (200)", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/activity-types", {
      cookie: admin.cookie,
      body: { name: "extra-miles" },
    });

    expect(response.status).toBe(200);
    const { item, created } =
      await readJson<FindOrCreateResult<ActivityTypeView>>(response);
    expect(created).toBe(false);
    expect(item.id).toBe("extra_miles");
  });

  it("nama kosong atau tanpa huruf/angka dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });

    for (const name of ["   ", "!!!"]) {
      const response = await api("POST", "/activity-types", {
        cookie: staff.cookie,
        body: { name },
      });
      expect(response.status).toBe(400);
      expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
        "name",
      );
    }
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("POST", "/activity-types", {
      body: { name: "Tanpa login" },
    });
    expect(response.status).toBe(401);
  });
});

describe("tambah tipe aktivitas hanya Admin_Global (Req 5.6, 5.7, 5.8)", () => {
  async function typeRows() {
    return getDb(env).select().from(schema.activityTypes);
  }

  it("staff, manager, dan Admin_Tenant dibalas 403 tanpa perubahan data", async () => {
    const actors = [
      await createTestActor({ role: "staff" }),
      await createTestActor({ role: "manager" }),
      await createTestActor({
        role: "staff",
        memberships: [{ tenantId: FIRST_TENANT_ID, isTenantAdmin: true }],
      }),
    ];
    const beforeTypes = await typeRows();
    const beforeAudit = await allAuditRows();

    for (const actor of actors) {
      // Nama baru maupun nama yang sudah ada sama-sama ditolak.
      for (const name of ["Tipe Selundupan", "extra-miles"]) {
        const response = await api("POST", "/activity-types", {
          cookie: actor.cookie,
          body: { name },
        });
        expect(response.status, name).toBe(403);
        expect((await readJson<ErrorBody>(response)).error.code).toBe(
          "forbidden",
        );
      }
    }

    expect(await typeRows()).toEqual(beforeTypes);
    expect(await allAuditRows()).toEqual(beforeAudit);
  });

  it("Admin_Global membuat tipe baru (201) dan memakai tipe lama (200)", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const created = await api("POST", "/activity-types", {
      cookie: admin.cookie,
      body: { name: "Workshop Admin" },
    });
    expect(created.status).toBe(201);
    const { item } =
      await readJson<FindOrCreateResult<ActivityTypeView>>(created);
    expect(item.name).toBe("Workshop Admin");
    expect(await auditRowsFor("activity_type", item.id)).toHaveLength(1);

    const reused = await api("POST", "/activity-types", {
      cookie: admin.cookie,
      body: { name: "extra-miles" },
    });
    expect(reused.status).toBe(200);
    expect(
      (await readJson<FindOrCreateResult<ActivityTypeView>>(reused)).item.id,
    ).toBe("extra_miles");
  });

  it("flag permissions.manageActivityTypes di /api/me hanya untuk Admin_Global", async () => {
    const cases = [
      [await createTestActor({ role: "staff" }), false],
      [await createTestActor({ role: "manager" }), false],
      [
        await createTestActor({
          role: "staff",
          memberships: [{ tenantId: FIRST_TENANT_ID, isTenantAdmin: true }],
        }),
        false,
      ],
      [await createTestActor({ role: "staff", isAdmin: true }), true],
    ] as const;

    for (const [actor, expected] of cases) {
      const response = await api("GET", "/me", { cookie: actor.cookie });
      expect(response.status).toBe(200);
      const me = await readJson<MeResponse>(response);
      expect(me.permissions.manageActivityTypes).toBe(expected);
    }
  });
});
