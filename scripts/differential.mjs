import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { readD1Migrations } from "@cloudflare/vitest-plugin";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { symmetricEncrypt } from "better-auth/crypto";
import { testUtils } from "better-auth/plugins";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { getDb, schema } from "../worker/db/client.ts";
import w from "../worker/index.ts";

const mf = new Miniflare(
  convertV4MiniflareOptions({
    script: "export default {fetch(){return new Response()}}",
    modules: true,
    d1Databases: ["DB"],
    r2Buckets: ["ATTACHMENTS"],
    verbose: false,
  }),
);
const origin = "http://localhost:5173",
  base = "http://127.0.0.1:31983";
const net = globalThis.fetch;
globalThis.fetch = async (url, ...opts) => {
  const u = new URL(url.url || url);
  if (u.origin === base) return net(url, ...opts);
  if (
    ![
      "gmail.googleapis.com",
      "www.googleapis.com",
      "example.invalid",
      "openrouter.ai",
    ].includes(u.hostname)
  )
    throw Error(`Unexpected upstream ${u.hostname}`);
  const target =
    base +
    "/fixtures" +
    u.pathname.replace("/api/v1/chat/completions", "/chat/completions") +
    u.search;
  return net(target, ...opts);
};
const pg = (sql) =>
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "radar-parity-db",
      "psql",
      "-qAt",
      "-U",
      "radar",
      "-d",
      "radar_parity",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: sql, encoding: "utf8" },
  ).trim();
try {
  globalThis.caches = await mf.getCaches();
  const DB = await mf.getD1Database("DB");
  const env = {
    DB,
    OPENROUTER_API_KEY: "fixture-only",
    ATTACHMENTS: await mf.getR2Bucket("ATTACHMENTS"),
    BETTER_AUTH_SECRET: "test-only-secret-0123456789-abcdefghijklmnop",
    BETTER_AUTH_URL: origin,
    GOOGLE_CLIENT_ID: "example",
    GOOGLE_CLIENT_SECRET: "example",
    AI_PROVIDER_SECRET: "synthetic-test-only-00000000000000000000",
  };
  for (const m of await readD1Migrations("migrations"))
    await DB.batch(m.queries.map((q) => DB.prepare(q)));
  // Match a fresh PostgreSQL install: original grants are optional.
  await DB.prepare("delete from tenant_members").run();
  await DB.prepare("delete from personnel").run();
  const auth = betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: origin,
    basePath: "/api/auth",
    database: drizzleAdapter(getDb(env), { provider: "sqlite", schema }),
    plugins: [testUtils()],
  });
  const test = (await auth.$context).test;
  const cookies = {};
  const pgcookies = {};
  let pgs = "";
  for (const [id, role] of [
    ["o", "staff"],
    ["x", "staff"],
    ["a", "admin"],
    ["m", "manager"],
  ]) {
    const email = `audit${id}@berca.co.id`,
      name = `Audit ${id}`;
    const u = await test.saveUser(
      test.createUser({ name, email, emailVerified: true }),
    );
    const cookie = (await test.login({ userId: u.id })).headers.get("cookie");
    cookies[id] = cookie;
    if (id === "o") {
      const encrypt = (data) =>
        symmetricEncrypt({ key: env.BETTER_AUTH_SECRET, data });
      await getDb(env)
        .insert(schema.account)
        .values({
          id: "grant",
          accountId: "fixture",
          providerId: "google",
          userId: u.id,
          scope:
            "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.readonly",
          accessToken: await encrypt("fixture"),
          refreshToken: await encrypt("fixture"),
          accessTokenExpiresAt: new Date(Date.now() + 3600000),
          updatedAt: new Date(),
        });
    }
    const key = crypto.randomUUID();
    pgcookies[id] = `radar_session=${key}`;
    // Values here come from our constant roster and Better Auth's test user generator.
    assert.match(u.id, /^[a-zA-Z0-9_-]+$/);
    const user = `insert into personnel(id,email,full_name,short_name,role,user_id,is_admin)
      values ('${id}','${email}','${name}','${id}','${role}','${u.id}',${role === "admin"})`;
    await DB.prepare(user).run();
    pgs += `insert into "user"(id,email,name,email_verified) values('${u.id}','${email}','${name}',true);
      ${user};
      insert into session(id,user_id,token,expires_at,updated_at) values('${id}','${u.id}','${key}',4102444800000,0);`;
  }
  const both = async (sql) => {
    await DB.batch(
      sql
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => DB.prepare(s)),
    );
    pg(sql);
  };
  const exec = async (side, actor, method, path, body, team) => {
    const headers = {
      origin,
      cookie: (side ? pgcookies : cookies)[actor] || "",
    };
    if (team) headers["x-tenant-ids"] = team;
    let payload;
    if (body === "FILE") {
      payload = new FormData();
      payload.append(
        "file",
        new Blob(["Local audit"], { type: "text/plain" }),
        "test.txt",
      );
    } else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const init = { method, headers, body: payload };
    const r = side
      ? await fetch(`${base}/api${path}`, init)
      : await w.fetch(new Request(`${origin}/api${path}`, init), env, {
          waitUntil() {},
        });
    let raw = await r.text(),
      v;
    try {
      v = JSON.parse(raw);
    } catch {
      v = raw;
      if (path === "/chat" && r.ok) {
        assert.equal(r.headers.get("x-vercel-ai-ui-message-stream"), "v1");
        const events = raw
          .split(/\r?\n/)
          .filter((s) => s.startsWith("data: ") && !s.includes("[DONE]"))
          .map((s) => JSON.parse(s.slice(6)));
        assert(
          events.some((e) => e.type === "finish") &&
            !events.some((e) => e.type === "error"),
          raw,
        );
        v = events
          .filter((e) => e.type === "text-delta")
          .map((e) => e.delta)
          .join("");
        assert.equal(v, "Fixture reply");
      }
    }
    if (path.endsWith("/download") && r.ok)
      v = [
        v,
        r.headers.get("content-disposition"),
        r.headers.get("cache-control"),
        r.headers.get("content-type"),
      ];
    return [r.status, v];
  };

  pg(pgs);
  const linked = await fetch(`${base}/api/auth/link-social`, {
    method: "POST",
    headers: {
      origin,
      cookie: pgcookies.o,
      "content-type": "application/json",
    },
    body: JSON.stringify({ provider: "google" }),
  });
  const nonce = linked.headers.get("set-cookie").split(";")[0];
  const state = new URL((await linked.json()).url).searchParams.get("state");
  const cb = await fetch(
    `${base}/api/auth/callback/google?code=fixture&state=${state}`,
    { redirect: "manual", headers: { cookie: `${pgcookies.o}; ${nonce}` } },
  );
  assert.equal(cb.status, 303);

  const thread = "a39ba92e-4660-4e6a-805b-44894675ebbf";
  await both(`
 insert into tenants(id,name,division,created_at,updated_at) values('ta','Team A','tps',0,0),('tb','Team B','ps',0,0);
 insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('ta','o',0,0),('tb','x',0,0),('ta','m',0,0),('ta','a',0,0);
 update personnel set supervisor_id='m' where id='o';
 insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values('c','ABC','abc','o',0,0);
 insert into sales_people(id,name,normalized_name,division_id,created_by,created_at,updated_at) values('s','Sales','sales','div_ci','o',0,0);
 insert into products(id,name,tenant_id,created_at,updated_at) values('pa','Demo','ta',0,0),('pb','Demo','tb',0,0);
 insert into personnel_products(personnel_id,product_id,tenant_id,assigned_at) values('o','pa','ta',0),('x','pb','tb',0);
 insert into chat_threads(id,personnel_id,title,created_at,updated_at) values('${thread}','o','Empty',0,0);
 insert into import_batches(id,personnel_id,from_date,to_date,sources,item_count,created_at) values('batch','o','2026-01-01','2026-01-01','gmail',3,1);
 ${[1, 2, 3].map((n) => `insert into import_candidates(id,batch_id,personnel_id,source_kind,source_id,source_title,source_date,source_from,target,fields_json,created_at,updated_at) values('g${n}','batch','o','gmail','seedmail${n}','Local mail','2026-01-01','local@example.invalid','activity','{"summary":"Demo","date":"2026-01-01","activity_type":"Meeting"}',1,1);`).join("")}
`);
  const all = readFileSync("backend/src/http_tests/routes.txt", "utf8")
    .trim()
    .split(/\r?\n/);
  async function suite(side) {
    const results = [];
    async function query(actor, method, path, body, team) {
      const pattern = all.find(
        (k) =>
          new RegExp(`^${k.replace(/:[a-zA-Z]+/g, "[^/]+")}$`).test(
            `${method} ${path.split("?")[0]}`,
          ) &&
          !(
            /projects\/(bulk|link-candidates)$/.test(path.split("?")[0]) &&
            k.endsWith("/:id")
          ),
      );
      const [s, v] = await exec(side, actor, method, path, body, team);
      assert(pattern, path);
      if (s < 200 || s >= 300) console.error(side, method, path, s, v);
      results.push([pattern, actor, s, v]);
      return v || {};
    }
    const o = (...x) => query("o", ...x),
      a = (...x) => query("a", ...x),
      x = (...p) => query("x", ...p);

    for (const path of [
      "/me",
      "/me/profile",
      "/activities",
      "/activity-types",
      "/certifications",
      "/certifications/issuers",
      "/chat/threads",
      `/chat/threads/${thread}`,
      "/customers",
      "/divisions",
      "/google-import/batches",
      "/google-import/batches/batch",
      "/google/status",
      "/personnel",
      "/products",
      "/products/suggestions",
      "/projects",
      "/sales-people",
      "/saved-views?page=funnel",
      "/settings",
      "/suggestions/implemented",
      "/targets?year=2026",
    ])
      await o("GET", path);
    for (const path of [
      "/settings/ai-models",
      "/ai-providers",
      "/settings/ai-usage?month=2026-01",
      "/suggestions",
      "/tenants",
      "/tenants/ta/members",
    ])
      await a("GET", path);
    await o("PUT", "/me/tenant-selection", { tenant_ids: ["ta"] });
    await o("PATCH", "/me/profile", { full_name: "Audit Owner" });
    await a("PATCH", "/settings", { stale_days: 12, ai_model: "fixture" });
    await o("POST", "/google/test", {});
    const scan = await o("POST", "/google-import/scan", {
      from: "2026-01-01",
      to: "2026-01-01",
      sources: ["gmail"],
    });
    assert.equal(
      scan.candidates?.[0]?.fields.summary,
      "Fixture meeting",
      JSON.stringify(scan),
    );
    await o("PATCH", "/google-import/candidates/g1", {
      fields: {
        summary: "Meeting",
        activity_type: "Meeting",
        date: "2026-01-01",
      },
    });
    await o("POST", "/google-import/commit", { ids: ["g1"] });
    await o("POST", "/google-import/skip", { ids: ["g2"] });
    await o("POST", "/google-import/ignore", {
      candidate_id: "g3",
      kind: "sender",
    });
    await o("POST", "/chat", {
      thread_id: thread,
      message: {
        id: "u",
        role: "user",
        parts: [{ type: "text", text: "Test" }],
      },
    });
    await o("DELETE", `/chat/threads/${thread}`);
    const act = await o("POST", "/activities", {
      summary: "Audit",
      type_id: "meeting",
      date: "2026-01-01",
    });
    await o("PATCH", `/activities/${act.id}`, { summary: "Updated" });
    const cert = await o("POST", "/certifications", {
      kind: "training",
      name: "Audit",
      issuer: "Example",
      status: "done",
      date: "2026-01-01",
    });
    await o("PATCH", `/certifications/${cert.id}`, { name: "Renamed" });
    const prod = await a("POST", "/products", { name: "Lab", tenant_id: "ta" });
    await a("PATCH", `/products/${prod.id}`, { name: "Lab test" });
    await a("DELETE", `/products/${prod.id}`);
    const view = await o("POST", "/saved-views", {
      name: "Sample",
      page: "funnel",
      state: {},
    });
    await o("PATCH", `/saved-views/${view.id}`, { name: "Saved" });
    await o("DELETE", `/saved-views/${view.id}`);
    const target = await a("PUT", "/targets", {
      product_name: "Demo",
      year: 2026,
      currency: "USD",
      q1: 1,
      q2: 2,
      q3: 5,
      q4: 6,
    });
    await a("DELETE", `/targets/${target.id}`);
    const sug = await o("POST", "/suggestions", {
      title: "Audit",
      body: "Sign off",
    });
    await a("PATCH", `/suggestions/${sug.id}`, { status: "in_review" });
    const div = await a("POST", "/divisions", {
      code: "DIVX",
      name: "Test Division",
    });
    await a("PATCH", `/divisions/${div.item?.id || div.id}`, {
      name: "Updated Division",
    });
    await a("POST", "/activity-types", { name: "Coffee" });
    for (const [path, into, extra] of [
      ["/customers", "c", {}],
      ["/sales-people", "s", { division_id: "div_ci" }],
    ]) {
      const r = await a("POST", path, { name: "Example", ...extra });
      const id = r.item?.id || r.id;
      await a("PATCH", `${path}/${id}`, { name: "New Example" });
      await a("POST", `${path}/${id}/merge`, { into_id: into });
    }
    const team = await a("POST", "/tenants", {
      name: "Audit Team",
      division: "ps",
    });
    const teamPath = `/tenants/${team.id || team.item?.id}`;
    await a("PATCH", teamPath, { name: "Audit Changed" });
    await a("POST", `${teamPath}/members`, {
      personnel_id: "m",
      product_ids: [],
    });
    await a("PATCH", `${teamPath}/members/m`, { is_tenant_admin: true });
    await a("POST", `${teamPath}/archive`);
    await a("GET", `${teamPath}/reactivation-preview`);
    await a("POST", `${teamPath}/reactivate`);
    await a("POST", `${teamPath}/archive`);
    await a("GET", `${teamPath}/delete-preview`);
    await a("DELETE", teamPath, { confirm_name: "Audit Changed" });
    const person = await a("POST", "/personnel", {
      role: "staff",
      email: "new.audit@berca.co.id",
      full_name: "New User",
      short_name: "New",
      tenant_id: "ta",
      product_ids: ["pa"],
    });
    await a("PATCH", `/personnel/${person.id}`, {
      full_name: "New User Updated",
    });
    await a("PUT", "/personnel/o/products", {
      tenant_id: "ta",
      product_ids: ["pa"],
    });
    const p = await o("POST", "/projects", {
      customer_id: "c",
      sales_person_id: "s",
      product_ids: ["pa"],
      stage_keys: ["presentation"],
      deal_value: 120,
    });
    const pp = `/projects/${p.id}`;
    // Rust pairs the only eligible PS at creation. The Worker needs an explicit join.
    assert.equal((await exec(side, "x", "GET", pp))[0], side ? 200 : 404);
    assert.equal(p.divisions.length, side ? 2 : 1);
    if (side) {
      const partner = p.divisions.find((d) => !d.is_origin);
      assert.equal(partner.owner.id, "x");
      assert.equal(partner.tenant.id, "tb");
      assert.equal(partner.can_leave, false);
      p.divisions = p.divisions.filter((d) => d.is_origin);
    }
    await x("GET", "/projects/link-candidates?customer_id=c&product_ids=pb");
    const joined = await x("POST", "/projects", {
      customer_id: "c",
      sales_person_id: "s",
      product_ids: ["pb"],
    });
    assert.equal(joined.id, p.id);
    await o("GET", pp);
    await o("PATCH", pp, { notes: "test" });
    await o("POST", "/projects/bulk", {
      ids: [p.id],
      patch: { distributor: "Test" },
    });
    const st = await o("POST", `${pp}/stages`, {
      stage: "sizing",
      date: "2026-01-04",
    });
    const sp = `${pp}/stages/${st.stages?.find((s) => s.stage === "sizing")?.id}`;
    await o("PATCH", sp, { date: "2026-01-05" });
    await o("DELETE", sp);
    const com = await o("POST", `${pp}/comments`, { body: "Sample comment" });
    const cp = `${pp}/comments/${com.id}`;
    await o("GET", `${pp}/comments`);
    await o("PATCH", cp, { body: "Edit" });
    await o("DELETE", cp);
    const f = await o("POST", `${pp}/attachments`, "FILE");
    const fp = `${pp}/attachments/${f.id}`;
    await o("GET", `${pp}/attachments`);
    await o("GET", `${fp}/download`);

    await o("GET", `${pp}/history`);
    await x("GET", pp);
    assert.equal((await exec(side, "x", "DELETE", pp))[0], 403);
    assert.equal((await exec(side, "x", "DELETE", fp))[0], 403);
    await o("DELETE", fp);
    // Axum also matches the owner in a partner team, so only compare an owner without deals.
    await x("GET", "/projects?tps=nobody");
    await a("GET", "/reports/summary?month=ALL", undefined, "ta,tb");
    await a("GET", "/reports/insights?year=2026&quarter=1", undefined, "ta,tb");
    await x("POST", `${pp}/leave`, { tenant_id: "tb" });
    assert.equal((await exec(side, "x", "GET", pp))[0], side ? 200 : 404);
    await o("DELETE", pp);
    const row = {
      customer: "PT Audit",
      products: "Demo",
      owner_email: "audito@berca.co.id",
      sales: "Sales",
      sales_division: "CI",
      deal_value: "Rp1.234.500,00",
      bant_need: "Ya",
      target_close: "DEC-Q4-FY26",
      stages: "Sizing,POC",
      poc_start: "27/01/2026",
    };
    await o("POST", "/projects/import/preview", { rows: [row] });
    await o("POST", "/projects/import/commit", {
      rows: [{ index: 0, row, action: "create" }],
    });
    await o("DELETE", `/activities/${act.id}`);
    await o("DELETE", `/certifications/${cert.id}`);
    const provider = await a("POST", "/ai-providers", {
      kind: "openai_compatible",
      model: "fixture",
      name: "Example",
      base_url: "https://example.invalid",
      api_key: "local-fixture-secret",
    });
    await a("PATCH", `/ai-providers/${provider.id}`, { name: "Updated" });
    await a("PUT", "/ai-providers/chain", {
      order: [provider.id],
      builtin_fallback: false,
    });
    const check = await a("POST", `/ai-providers/${provider.id}/test`);
    assert.equal(check.ok, true, JSON.stringify(check));
    assert.deepEqual(check.models, ["fixture"]);
    await a("DELETE", `/ai-providers/${provider.id}`);

    return results;
  }
  const left = await suite(false),
    right = await suite(true);
  assert.equal(new Set(all).size, 104);
  assert.deepEqual(new Set(left.map((x) => x[0])), new Set(all));
  assert.equal(left.length, right.length);
  const rows = new Map();
  for (const [i, [k, actor, code, v]] of left.entries()) {
    const [route, user, rs, r] = right[i];
    assert.equal(k, route);
    assert.equal(actor, user);
    assert(code >= 200 && code < 300, k);
    if (k === "POST /projects/:id/leave") {
      assert.equal(code, 201);
      assert.equal(rs, 409);
      assert.equal(r.error.code, "conflict");
      rows.set(k, [k, actor, code, rs, "shared deal cannot split"]);
      continue;
    }
    if (actor === "x" && ["POST /projects", "GET /projects/:id"].includes(k)) {
      const legacy = v.divisions.find((d) => !d.is_origin);
      assert.equal(legacy.can_leave, true);
      assert.equal(r.divisions.find((d) => !d.is_origin).can_leave, false);
      legacy.can_leave = false;
    }
    assert.equal(rs, code, k);
    let note = "matched";
    if (k === "GET /activities") {
      assert.equal(r.has_more, false);
      delete r.has_more;
      note = "empty page with no further results";
    }
    if (k === "GET /reports/insights") {
      // This fixture has no committed deals in either currency.
      for (const product of r.products) {
        assert.deepEqual(product.commit, { idr: 0, usd: 0 });
        delete product.commit;
      }
    }
    if (
      [
        "POST /personnel",
        "PATCH /personnel/:id",
        "PUT /personnel/:id/products",
      ].includes(k)
    ) {
      // Only the Rust admin response includes the optional WhatsApp number.
      // Neither fixture supplies one. A populated number must fail parity.
      assert.equal(actor, "a");
      assert.equal(r.whatsapp_number, null, k);
      delete r.whatsapp_number;
      note = "matched with null admin WhatsApp number";
    }
    if (k === "GET /tenants/:id/delete-preview") {
      assert.match(v.retention_note, /D1 Time Travel/);
      assert.equal(
        r.retention_note,
        "Pemulihan bergantung pada ketersediaan cadangan database.",
      );
      v.retention_note = r.retention_note;
      note = "PostgreSQL recovery text";
    }
    if (k === "GET /projects/:id/history") {
      // Both sort by time and then random IDs. Creation and the first stage can share a millisecond.
      for (const body of [v, r]) {
        assert(body.items.length >= 4);
        assert(
          body.items.every(
            (event, n) => !n || event.at <= body.items[n - 1].at,
          ),
        );
        body.items.sort((a, b) => a.kind.localeCompare(b.kind));
      }
      const join = (body) =>
        body.items.find((e) => e.kind === "division_joined");
      assert.equal(join(v).actor.id, "x");
      assert.equal(join(r).actor.id, "o");
      join(v).actor = join(r).actor;
      note = "chronology and event content";
    }
    if (k === "POST /chat") note = "mock SSE text and completion";
    if (["GET /targets", "PUT /targets", "GET /reports/insights"].includes(k)) {
      // Monthly plan fields and the planning rate exist only in PostgreSQL.
      for (const body of [r, ...(r.items ?? [])])
        for (const field of [
          "usd_idr_rate",
          "months",
          "actuals",
          "tier",
          "fy_start",
          "principal_ytd",
          "previous_actual",
          "aliases",
        ])
          delete body[field];
      note = "quarterly fields";
    }
    if (
      [
        "/google/test",
        "/google-import/scan",
        "/settings/ai-models",
        "/ai-providers/:id/test",
      ].some((p) => k.endsWith(` ${p}`))
    )
      note = "mock provider";
    assert.deepEqual(clean(v), clean(r), k);
    rows.set(k, [k, actor, code, rs, note]);
  }
  function clean(v, key) {
    if (Array.isArray(v)) return v.map((x) => clean(x));
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k]) => {
            // Additive Rust fields are covered by the Rust router tests.
            if (["brand_key", "license_end"].includes(k)) return false;
            // These paired projects have no contract history in either backend.
            if ("funnel_status" in v && "customer" in v) {
              if (k === "legacy_renewal" && v[k] === false) return false;
              if (
                k === "renewal_entries" &&
                Array.isArray(v[k]) &&
                !v[k].length
              )
                return false;
            }
            if (
              "funnel_status" in v &&
              "customer" in v &&
              ["revision", "funnel_revision", "decision_at"].includes(k)
            )
              return false;
            if (
              "batch_id" in v &&
              "fields" in v &&
              [
                "version",
                "association_revision",
                "review_state",
                "conflict_code",
              ].includes(k)
            )
              return false;
            if (
              "evidence" in v &&
              "personnel" in v &&
              ["project_id", "project_name"].includes(k) &&
              v[k] === null
            )
              return false;
            return true;
          })
          .map(([k, x]) => [k, clean(x, k)]),
      );
    if (
      typeof v === "number" &&
      v > 1760000000000 &&
      [
        "at",
        "created_at",
        "updated_at",
        "joined_at",
        "assigned_at",
        "archived_at",
        "deleted_at",
        "last_used_at",
      ].includes(key)
    )
      return "TIME";
    if (typeof v === "string")
      return v.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "ID");
    return v;
  }
  for (const route of all) {
    const [method, path] = route.replace(/:[a-zA-Z]+/g, "missing").split(" ");
    const args = ["o", method, path, method === "GET" ? undefined : {}];
    const [l, v] = await exec(false, ...args),
      [r, w] = await exec(true, ...args);
    if (route === "POST /projects/:id/leave") {
      assert.equal(l, 400);
      assert.equal(r, 409);
      assert.equal(w.error.code, "conflict");
    } else if (l >= 400) {
      assert.equal(l, r, route);
      assert(w.error?.requestId && w.error?.message && w.error?.code, route);
      assert.equal(v.error.code, w.error.code, route);
    } else assert.equal(l, r, route);
    const [anon] = await exec(true, "anonymous", method, path, args[3]);
    assert.equal(anon, 401, route);
    rows.get(route).push(l, r, anon);
  }
  const matrix = `${[
    "Route,Actor,Worker,Rust,Body comparison,Staff Worker,Staff Rust,Anonymous Rust",
    ...all.map((k) => rows.get(k).join(",")),
  ].join("\n")}\n`;
  if (process.env.WRITE_MATRIX === "1")
    writeFileSync("docs/route-parity.csv", matrix);
  else
    assert.equal(
      readFileSync("docs/route-parity.csv", "utf8").replaceAll("\r\n", "\n"),
      matrix,
    );
  // Follow-up checks use the same isolated database and session as the paired suite.
  const project = pg(
    "select id from projects where deleted_at is null and owner_id='o'",
  );
  assert.match(project, /^[a-f0-9-]{36}$/);
  const api = `${base}/api/projects/${project}/attachments`;
  const headers = { origin, cookie: pgcookies.o };
  const content = new Uint8Array(1024 * 1024).fill(65);
  const started = performance.now();
  await Promise.all(
    Array.from({ length: 4 }, async (_, i) => {
      const form = new FormData();
      form.append(
        "file",
        new Blob([content], { type: "text/plain" }),
        `parallel-${i}.txt`,
      );
      const response = await fetch(api, {
        method: "POST",
        headers,
        body: form,
      });
      assert.equal(response.status, 201);
      const { id } = await response.json();
      const url = `${api}/${id}`;
      const download = await fetch(`${url}/download`, { headers });
      assert.equal(download.status, 200);
      assert.deepEqual(new Uint8Array(await download.arrayBuffer()), content);
      assert.equal(
        (await fetch(url, { headers, method: "DELETE" })).status,
        200,
      );
      assert.equal((await fetch(`${url}/download`, { headers })).status, 404);
    }),
  );
  assert.equal(pg("select count(*) from project_attachment_bytes"), "0");
  console.log(
    "4 concurrent 1 MiB upload, download and delete cycles (ms)",
    Math.round(performance.now() - started),
  );
  const previewStart = performance.now();
  const [code, report] = await exec(
    true,
    "o",
    "POST",
    "/projects/import/preview",
    {
      rows: Array.from({ length: 500 }, (_, i) => ({
        customer: `New ${i}`,
        products: "Demo",
        sales: "Sales",
        owner_email: "audito@berca.co.id",
        deal_value: "1000",
      })),
    },
  );
  assert.equal(code, 200);
  assert.equal(report.counts.new, 500);
  console.log(
    "500-row preview (ms)",
    Math.round(performance.now() - previewStart),
  );
  assert.equal(
    pg(
      "select count(*) from projects where deleted_at is null and owner_id='o'",
    ),
    "1",
  );
  assert.equal(
    pg(
      "select string_agg(version::text,',' order by version) from _sqlx_migrations where success",
    ),
    "1,2,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27",
  );
  // SMTP settings are PostgreSQL-only. Check their schema before comparing shared columns.
  assert.equal(
    pg(
      "select string_agg(column_name||':'||data_type||':'||is_nullable,',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='smtp_settings'",
    ),
    "singleton:boolean:NO,enabled:boolean:NO,encrypted_config:text:NO,revision:bigint:NO",
  );
  // Renewals runs only on PostgreSQL. Verify its schema before comparing shared columns.
  assert.deepEqual(
    pg(
      "select table_name||':'||string_agg(column_name,',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name like 'renewal\\_%' group by table_name order by table_name",
    ).split("\n"),
    [
      "renewal_alert_log:id,service_id,milestone,happened_at,escalation,recipient_id",
      "renewal_alerts:service_id,seq,ends_on,personnel_id,tenant_id,division,days,milestone",
      "renewal_events:service_id,revision,actor_id,happened_at,action,detail",
      "renewal_periods:service_id,seq,starts_on,ends_on,amount,currency,source_id,successor_id,successor_full_value",
      "renewal_quotes:project_id,sent_on,recorded_by",
      "renewal_register:id,tenant_id,owner_id,customer_id,sales_person_id,product_id,kind,contract_number,origin_id,initial_end,marketing_team_id,marketing_owner_id,stopped,revision,seq,starts_on,ends_on,amount,currency,source_id,successor_id,successor_full_value,next_end,next_start,next_amount,next_currency,ps_id,sales_id,funnel_status,sent_on,today,status",
      "renewal_services:id,tenant_id,owner_id,customer_id,sales_person_id,product_id,kind,contract_number,origin_id,initial_end,marketing_team_id,marketing_owner_id,stopped,revision,notes,technical_team_id,technical_owner_id",
    ],
  );
  const d1Schema = await DB.prepare(
    "select m.name as t,p.name as c from sqlite_master m join pragma_table_info(m.name) p where m.type='table' and m.name not like 'sqlite_%' and m.name not like '_cf_%'",
  ).all();
  const columns = pg(
    "select table_name||'.'||column_name from information_schema.columns where table_schema='public' and table_name not in ('project_attachment_bytes','_sqlx_migrations','integration_connections','project_sources','source_events','change_proposals','proposal_evidence','project_records','activity_aliases','activity_evidence','work_aliases','target_rates','job_runs','notifications','reminders','notification_preferences','suggestion_dismissals','google_autoscan','email_outbox','backup_runs','legacy_team_connections','whatsapp_identities','personnel_whatsapp','whatsapp_lid_links','next_steps','kpi_items','kpi_results','smtp_settings','renewal_services','renewal_periods','renewal_quotes','renewal_events','renewal_register','renewal_alerts','renewal_alert_log') and (table_name,column_name) not in (('projects','decision_at'),('activities','review_revision'),('import_candidates','association_revision'),('import_candidates','conflict_code'),('import_candidates','reviewed_revision'),('projects','revision'),('projects','funnel_revision'),('import_candidates','baseline'),('import_candidates','source_excerpt'),('import_candidates','review_version'),('product_targets','months'),('product_targets','actuals'),('product_targets','tier'),('product_targets','fy_start'),('product_targets','principal_ytd'),('product_targets','previous_actual'),('product_targets','aliases'),('product_targets','usd_idr_rate'),('product_targets','brand_keys'),('projects','license_end'),('projects','renewed_from'),('sales_people','email'))",
  ).split("\n");
  assert.deepEqual(
    d1Schema.results.map((x) => `${x.t}.${x.c}`).sort(),
    columns.sort(),
  );
  console.log("PostgreSQL and D1 application columns", columns.length);

  const { verifyBrowser } = await import("./browser-smoke.mjs");
  await verifyBrowser(pgcookies.o, origin, base);
  console.log(
    rows.size,
    "routes,",
    left.length,
    "successful paired samples, 103 matching staff statuses and one protected shared deal, 104 anonymous 401s",
  );
} finally {
  await mf.dispose();
}
