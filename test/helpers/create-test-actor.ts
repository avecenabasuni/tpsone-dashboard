// Helper test: membuat user, session, dan personnel langsung di D1, lalu
// menghasilkan cookie session yang sah untuk request ke Worker.
//
// Cookie dibuat lewat plugin resmi `testUtils` Better Auth (`ctx.test.login`),
// yang membuat baris session dan menandatangani token dengan secret instance
// auth. Plugin dipasang pada instance auth khusus test (bukan `createAuth` di
// produksi) dengan `secret`, `baseURL`, `basePath`, dan database yang sama,
// jadi cookie yang dihasilkan valid untuk `createAuth(env)` di Worker. Secret
// berasal dari binding test (`vitest.config.ts`), bukan `.dev.vars`.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { Actor, Role } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";

export type TestActorOptions = {
  role?: Role;
  /** `true` = role `admin` (menimpa `role`). */
  isAdmin?: boolean;
  /** Atasan langsung (`personnel.supervisor_id`). */
  supervisorId?: string;
  /** `false` membuat personnel nonaktif sejak awal. Default `true`. */
  active?: boolean;
  /** Awalan email, default unik per pemanggilan. Domain selalu berca.co.id. */
  emailPrefix?: string;
  fullName?: string;
  shortName?: string;
  /**
   * Keanggotaan Tenant personnel. Default: satu keanggotaan Tenant_Pertama
   * `tnt_tps1` dengan status sama dengan `active` (seperti hasil migrasi 0018
   * dan penambahan personnel di Tahap_1). `[]` membuat personnel tanpa
   * keanggotaan.
   */
  memberships?: TestMembership[];
};

export type TestMembership = {
  tenantId: string;
  isTenantAdmin?: boolean;
  /** Default sama dengan status personnel. */
  active?: boolean;
  /** Default `Date.now()`. Menentukan Keanggotaan_Terakhir. */
  updatedAt?: number;
};

export type TestActor = {
  actor: Actor;
  /** Nilai header `Cookie` yang berisi session token bertanda tangan. */
  cookie: string;
  /** Header siap pakai: `{ cookie }`. */
  headers: { cookie: string };
  sessionToken: string;
  sessionId: string;
};

let counter = 0;

async function getTestAuthContext() {
  // Impor dinamis: memuat Better Auth (dan barrel plugin) butuh beberapa detik
  // pada panggilan pertama, jadi hanya terjadi bila test benar-benar memakainya.
  const [{ betterAuth }, { drizzleAdapter }, { testUtils }] = await Promise.all(
    [
      import("better-auth"),
      import("better-auth/adapters/drizzle"),
      import("better-auth/plugins"),
    ],
  );

  const testAuth = betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    database: drizzleAdapter(getDb(env), { provider: "sqlite", schema }),
    plugins: [testUtils()],
  });

  return (await testAuth.$context).test;
}

/**
 * Buat actor lengkap: user Better Auth, personnel (tertaut lewat `user_id`),
 * dan session dengan cookie yang sah. Default: staff aktif non-admin.
 */
export async function createTestActor(
  options: TestActorOptions = {},
): Promise<TestActor> {
  counter += 1;
  const role: Role = options.isAdmin ? "admin" : (options.role ?? "staff");
  const isAdmin = role === "admin";
  const active = options.active ?? true;
  const prefix = options.emailPrefix ?? `tes.${role}${counter}`;
  const email = `${prefix}@berca.co.id`;
  const fullName = options.fullName ?? `Tes ${role} ${counter}`;
  const shortName = options.shortName ?? `Tes${counter}`;
  const personnelId = `psn_test_${counter}`;

  const test = await getTestAuthContext();

  const user = await test.saveUser(
    test.createUser({ email, name: fullName, emailVerified: true }),
  );

  const db = getDb(env);
  await db.insert(schema.personnel).values({
    id: personnelId,
    email,
    fullName,
    shortName,
    role,
    isAdmin,
    supervisorId: options.supervisorId ?? null,
    active,
    userId: user.id,
  });

  const memberships = options.memberships ?? [{ tenantId: FIRST_TENANT_ID }];
  if (memberships.length > 0) {
    const now = Date.now();
    await db.insert(schema.tenantMembers).values(
      memberships.map((m) => {
        const memberActive = m.active ?? active;
        return {
          tenantId: m.tenantId,
          personnelId,
          isTenantAdmin: memberActive && (m.isTenantAdmin ?? false),
          active: memberActive,
          createdAt: now,
          updatedAt: m.updatedAt ?? now,
        };
      }),
    );
  }

  const login = await test.login({ userId: user.id });
  const cookie = login.headers.get("cookie");
  if (!cookie) {
    throw new Error("testUtils.login tidak menghasilkan header cookie");
  }

  return {
    actor: {
      personnelId,
      userId: user.id,
      email,
      fullName,
      shortName,
      role,
      isAdmin,
    },
    cookie,
    headers: { cookie },
    sessionToken: login.token,
    sessionId: login.session.id,
  };
}

/**
 * Buat user Better Auth dan session untuk personnel yang sudah ada (contoh:
 * hasil `POST /api/personnel`), lalu tautkan `personnel.user_id`.
 */
export async function loginAsPersonnel(personnelId: string): Promise<{
  cookie: string;
}> {
  const db = getDb(env);
  const person = await db.query.personnel.findFirst({
    where: eq(schema.personnel.id, personnelId),
  });
  if (!person) {
    throw new Error(`personnel ${personnelId} tidak ada`);
  }
  const test = await getTestAuthContext();
  const user = await test.saveUser(
    test.createUser({
      email: person.email,
      name: person.fullName,
      emailVerified: true,
    }),
  );
  await db
    .update(schema.personnel)
    .set({ userId: user.id })
    .where(eq(schema.personnel.id, personnelId));
  const login = await test.login({ userId: user.id });
  const cookie = login.headers.get("cookie");
  if (!cookie) {
    throw new Error("testUtils.login tidak menghasilkan header cookie");
  }
  return { cookie };
}

/** Ubah status aktif personnel milik actor (session lama tetap ada). */
export async function setPersonnelActive(
  testActor: TestActor,
  active: boolean,
): Promise<void> {
  await getDb(env)
    .update(schema.personnel)
    .set({ active })
    .where(eq(schema.personnel.id, testActor.actor.personnelId));
}
