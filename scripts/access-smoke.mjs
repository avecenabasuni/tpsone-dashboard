// Run against the local SPA (npm run dev), with all API traffic intercepted.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const team = { id: "demo", name: "Demo", role: "member" };
  const me = {
    actor: {
      personnelId: "demo",
      email: "demo@example.invalid",
      fullName: "Demo",
      shortName: "Demo",
      role: "staff",
      isAdmin: false,
    },
    permissions: { manageTenants: false },
    tenants: { access: [team], selected: [team.id] },
    org: { subordinate_ids: [] },
  };
  const candidates = ["certification", "activity"].map((target, i) => ({
    id: "candidate-" + i,
    target,
    version: 3,
    status: "pending",
    source: { kind: "gmail", title: "Demo " + i, date: "2026-01-10" },
    fields: { summary: "Ringkasan " + i },
    confidence: 90,
  }));
  const commits = [];
  let releaseActivities;
  const waiting = new Promise((resolve) => {
    releaseActivities = resolve;
  });
  let releaseReport;
  const delayReport = new Promise((resolve) => {
    releaseReport = resolve;
  });
  const periods = [];
  let signedIn = false;
  let googleStatus = "connected";
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/reports/summary") {
      const params = new URL(route.request().url()).searchParams;
      const month = params.get("month");
      periods.push([month, params.get("tps")]);
      const [year, end] = month.split("-").map(Number);
      const trend = Array.from({ length: 6 }, (_, i) => ({
        month: new Date(Date.UTC(year, end - 6 + i, 1))
          .toISOString()
          .slice(0, 7),
        kpi: {
          projects_handled: periods.length === 2 && i === 0 ? 3 : 0,
          close_won: 0,
          win_rate: null,
          pipeline_count: 0,
        },
      }));
      const respond = () =>
        route.fulfill({
          json: {
            month,
            trend,
            kpi: { projects_handled: 0 },
            kpi_delta: null,
            productivity: { series: [] },
            cert_recap: { total: { training: 0, certification: 0 } },
            attention: { stale: [], poc_too_long: [], expiring_certs: [] },
          },
        });
      return periods.length === 2 ? delayReport.then(respond) : respond();
    }
    if (path === "/api/activities") {
      if (
        new URL(route.request().url()).searchParams.get("tps") ===
        me.actor.personnelId
      ) {
        const item = {
          id: "mine",
          personnel: { id: me.actor.personnelId },
          tenant: team,
          type: { name: "customer meeting" },
          date: "2026-01-10",
          summary: "Follow up",
        };
        return route.fulfill({
          json: {
            items: [
              { ...item, id: "other-actor", personnel: { id: "other" } },
              { ...item, id: "other-team", tenant: { id: "other" } },
              item,
            ],
          },
        });
      }
      return waiting.then(() => route.fulfill({ json: { items: [] } }));
    }
    if (path === "/api/certifications")
      return route.fulfill({ status: 503, json: {} });
    if (path === "/api/google-import/batches")
      return route.fulfill({
        json: {
          items: ["demo", "previous"].map((id) => ({
            id,
            from: "2026-01-09",
            to: "2026-01-10",
            item_count: 2,
            counts: { pending: 2 },
          })),
        },
      });
    if (path === "/api/google-import/batches/demo")
      return route.fulfill({ json: { id: "demo", candidates } });
    if (path === "/api/google-import/commit") {
      const body = route.request().postDataJSON();
      commits.push(body);
      return route.fulfill({
        json: {
          items: candidates
            .filter((c) => body.ids.includes(c.id))
            .map((c) => ({ ...c, status: "imported" })),
        },
      });
    }
    if (path === "/api/me") {
      return route.fulfill(signedIn ? { json: me } : { status: 401, json: {} });
    }
    if (path === "/api/google/status") {
      return route.fulfill({ json: { status: googleStatus } });
    }
    if (
      path === "/api/auth/sign-in/social" ||
      path === "/api/auth/link-social"
    ) {
      return route.fulfill({ json: { redirect: false } });
    }
    return route.fulfill({ json: [] });
  });

  const deepLink = "/funnel?project=demo-123#detail";
  await page.goto(deepLink);
  const login = page.getByRole("button", { name: "Lanjutkan dengan Google" });
  await login.waitFor();
  if (process.env.RADAR_SHOTS) {
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        animations: "disabled",
        path: `${process.env.RADAR_SHOTS}/login${width}.png`,
      });
    }
  }
  assert.equal(new URL(page.url()).searchParams.get("returnTo"), deepLink);
  const oauth = page.waitForRequest("**/api/auth/sign-in/social");
  await login.click();
  const body = (await oauth).postDataJSON();
  assert.equal(body.callbackURL, deepLink);
  assert.equal(
    new URL(body.errorCallbackURL, baseURL).searchParams.get("returnTo"),
    deepLink,
  );

  signedIn = true;
  await page.goto("/login?returnTo=%2Fchangelog%23release");
  const trigger = page.getByRole("button", { name: "Tanya RADAR AI" });
  await trigger.waitFor();
  const navbar = page.locator("header").filter({ has: trigger });
  assert.equal(await navbar.locator("input,textarea").count(), 0);
  const checkTrigger = async (compact) => {
    const valid = await trigger.evaluate((el, compact) => {
      const frame = getComputedStyle(el);
      const loops = el
        .getAnimations({ subtree: true })
        .filter(
          (animation) => animation.effect.getTiming().iterations === Infinity,
        );
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      return (
        (compact
          ? el.clientWidth >= 44 &&
            el.clientHeight >= 44 &&
            !el.textContent.trim()
          : frame.backgroundImage.includes("linear-gradient")) &&
        frame.borderWidth === "0px" &&
        (reduced
          ? loops.length === 0
          : loops.length === 1 && loops[0].animationName === "ai-orbit") &&
        parseFloat(frame.borderRadius) < el.clientHeight / 2
      );
    }, compact);
    assert.ok(valid, compact ? "Mobile AI button" : "Desktop AI button");
  };
  await checkTrigger(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await checkTrigger(true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  const account = page
    .locator('[data-sidebar="footer"]')
    .getByRole("button", { name: "Menu pengguna, Demo" });
  await page.getByRole("button", { name: "Buka atau tutup navigasi" }).click();
  await account.click();
  const profile = page.getByRole("menuitem", { name: "Profil Saya" });
  await profile.waitFor();
  assert.equal(await profile.getAttribute("href"), "/settings?tab=profile");
  const accountLink = (name) => page.getByRole("menuitem", { name });
  assert.equal(
    await accountLink("Pengaturan").getAttribute("href"),
    "/settings",
  );
  assert.equal(
    await accountLink("Catatan Rilis").getAttribute("href"),
    "/changelog",
  );
  assert.equal(await accountLink("Tentang RADAR").count(), 0);
  assert.equal(await accountLink("Kelola Saran").count(), 0);
  await page.getByRole("menuitem", { name: "Keluar" }).waitFor();
  await page.keyboard.press("Escape");
  await account.and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Escape");
  await account.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#release");
  await page.getByRole("button", { name: "Buka atau tutup navigasi" }).click();
  await account.click();
  await accountLink("Kirim saran").click();
  await page.locator("#suggestion-title:focus").waitFor();
  await page.getByRole("button", { name: "Batal" }).click();
  await page.locator("#suggestion-title").waitFor({ state: "hidden" });
  await account.waitFor({ state: "hidden" });
  const dialog = page.getByRole("dialog", { name: "RADAR AI" });
  const input = page.getByRole("textbox", { name: "Pesan untuk AI" });
  await page.keyboard.press("Control+j");
  await dialog.waitFor();
  assert.equal(
    await page
      .locator('button[aria-label="Tanya RADAR AI"]')
      .getAttribute("aria-expanded"),
    "true",
  );
  await page.locator("textarea:focus").waitFor();
  assert.equal(await dialog.getAttribute("aria-modal"), "true");
  for (const key of [
    "Tab",
    "Shift+Tab",
    "Control+k",
    "Control+b",
    "Control+j",
  ]) {
    await page.keyboard.press(key);
    assert.ok(
      await dialog.evaluate((node) => node.contains(document.activeElement)),
      key,
    );
    assert.equal(await page.getByRole("dialog").count(), 1);
  }
  await input.fill("Draf lokal");
  await dialog.getByRole("button", { name: "Riwayat Chat" }).click();
  const history = page.getByRole("menu");
  await history.waitFor();
  await page.keyboard.press("Escape");
  await history.waitFor({ state: "hidden" });
  assert.ok(await dialog.isVisible());
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.locator('button[aria-label="Tanya RADAR AI"]:focus').waitFor();
  await trigger.click();
  assert.equal(await input.inputValue(), "Draf lokal");

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.getByRole("complementary", { name: "RADAR AI" }).waitFor();
  assert.equal(await input.inputValue(), "Draf lokal");
  await trigger.focus();
  assert.ok(await trigger.evaluate((node) => node === document.activeElement));
  await page.keyboard.press("Escape");
  assert.ok(await input.isVisible());
  await page.keyboard.press("Control+j");
  await page.locator("textarea:focus").waitFor();
  assert.equal(await input.inputValue(), "Draf lokal");
  await page.getByRole("button", { name: "Tutup panel AI" }).click();
  await trigger.and(page.locator(":focus")).waitFor();
  await checkTrigger(false);
  await account.waitFor();
  await page.getByRole("button", { name: "Lebarkan sidebar" }).click();
  const links = page.locator('[data-sidebar="content"] a');
  await links.first().waitFor();
  assert.deepEqual(
    await links.evaluateAll((nodes) => nodes.map((node) => node.pathname)),
    [
      "/dashboard",
      "/me",
      "/funnel",
      "/activities",
      "/certifications",
      "/google-import",
      "/hoshin",
      "/team",
    ],
  );
  await account.click();
  await profile.waitFor();
  await page.keyboard.press("Escape");
  await profile.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Ciutkan sidebar" }).click();
  await account.click();
  await accountLink("Kirim saran").waitFor();
  await page.keyboard.press("Escape");
  await account.and(page.locator(":focus")).waitFor();
  await trigger.click();
  await page.locator("textarea:focus").waitFor();
  assert.equal(await input.inputValue(), "Draf lokal");

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Pencarian Global" });
  await palette.locator('[cmdk-item][data-value="recent-mine"]').waitFor();
  assert.equal(
    await palette.locator('[cmdk-item][data-value^="recent-"]').count(),
    1,
  );
  await palette.getByRole("combobox").fill("Aktivitas");
  await palette.getByText(/Gagal memuat Sertifikasi/).waitFor();
  await palette.getByText(/Mencari di Aktivitas/).waitFor();
  const active = palette.locator("[cmdk-item][aria-selected=true]");
  assert.equal(await active.getAttribute("data-value"), "/activities");
  releaseActivities();
  await palette.getByText(/Mencari di Aktivitas/).waitFor({ state: "hidden" });
  assert.equal(await active.getAttribute("data-value"), "/activities");
  await page.keyboard.press("Escape");
  console.log("Delayed and failed search sources preserved the selected page.");
  await page.goto("/settings?tab=whatsapp");
  await page.waitForURL((url) => url.searchParams.get("tab") === "profile");
  assert.equal(await page.getByRole("tab", { name: "WhatsApp" }).count(), 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/google-import?tab=google");
  await page
    .getByRole("combobox", { name: "Riwayat Pindai" })
    .getByText(/09\/01\/2026 s.d. 10\/01\/2026/)
    .waitFor();
  assert.match(
    await page.locator("#gi-from").inputValue(),
    /^\d{2}\/\d{2}\/\d{4}$/,
  );
  assert.match(
    await page.locator("#gi-to").inputValue(),
    /^\d{2}\/\d{2}\/\d{4}$/,
  );
  const selectAll = page.getByRole("checkbox", {
    name: "Pilih semua usulan aktif yang terlihat",
  });
  await selectAll.click();
  await page
    .locator('[aria-label="Saring tujuan"]')
    .getByText("Sertifikasi", { exact: false })
    .click();
  await page.waitForURL(
    (url) => url.searchParams.get("target") === "certification",
  );
  const term = page.getByLabel("Cari usulan", { exact: true });
  await term.fill("Demo 0");
  assert.equal(new URL(page.url()).searchParams.get("batch"), "demo");
  assert.ok(!page.url().includes("Demo"));
  await page.getByText(/1 terlihat, 2 terpilih, 1 siap/).waitFor();
  if (process.env.RADAR_SHOTS)
    await page.screenshot({
      animations: "disabled",
      path: `${process.env.RADAR_SHOTS}/batch.png`,
    });
  await page.getByRole("button", { name: "Simpan 1 usulan" }).click();
  await page.getByText(/1 terlihat, 1 terpilih, 0 siap/).waitFor();
  assert.deepEqual(
    commits.map((c) => c.ids),
    [["candidate-0"]],
  );
  assert.equal(commits[0].snapshots["candidate-0"].version, 3);
  console.log(
    "Restricted settings and filtered import with hidden selection passed.",
  );
  await page.goto("/me");
  await page.getByText("Belum ada data untuk periode ini.").waitFor();
  const trend = page.getByRole("combobox", { name: "Metrik Tren Kinerja" });
  assert.equal(await trend.count(), 0);
  const previous = await page
    .getByRole("button", { name: "Pilih bulan" })
    .textContent();
  await page.getByRole("button", { name: "Bulan sebelumnya" }).click();
  const stale = page.getByText(
    /Data untuk .+ masih ditampilkan\. Memuat laporan untuk/,
  );
  await stale.waitFor();
  assert.ok((await stale.textContent()).includes(previous));
  releaseReport();
  await stale.waitFor({ state: "hidden" });
  await trend.waitFor();
  assert.deepEqual(
    await page
      .getByRole("radiogroup", { name: "Bulan pada Tren Kinerja" })
      .getByRole("radio")
      .evaluateAll((nodes) =>
        nodes.map((el) => el.getAttribute("aria-label").split(", ").at(-1)),
      ),
    ["3", "0", "0", "0", "0", "0"],
  );
  await trend.selectOption("win_rate");
  await page
    .getByText(
      /Tanda – berarti tidak ada deal yang ditutup sebagai Close Won atau Close Lost/,
    )
    .waitFor();
  assert.equal(periods.length, 2);
  assert.notEqual(periods[0][0], periods[1][0]);
  assert.ok(periods.every(([, id]) => id === me.actor.personnelId));
  console.log(
    "Personal report, empty state and delayed period transition passed.",
  );
  googleStatus = "reconnect_required";
  await page.goto("/funnel?project=demo-123&error=access_denied#detail");
  const reconnect = page.waitForRequest("**/api/auth/link-social");
  await page
    .getByRole("button", { name: "Hubungkan Google Workspace" })
    .click();
  const recovery = (await reconnect).postDataJSON();
  assert.equal(recovery.callbackURL, deepLink);
  assert.equal(recovery.errorCallbackURL, "/funnel?project=demo-123");

  googleStatus = "connected";
  me.permissions.manageSuggestions = true;
  await page.goto("/changelog");
  await account.click();
  assert.equal(
    await accountLink("Kelola Saran").getAttribute("href"),
    "/suggestions",
  );
  await page.keyboard.press("Escape");
  me.tenants = { access: [], selected: [] };
  await page.goto("/changelog");
  await page.getByRole("heading", { name: /Hubungi admin/ }).waitFor();
  const manage = page.getByRole("link", { name: "Kelola tim" });
  assert.equal(await manage.count(), 0);
  me.permissions.manageTenants = true;
  await page.reload();
  await manage.waitFor();
  assert.equal(await manage.getAttribute("href"), "/settings/tenants");
  assert.equal(await page.getByText(/Hubungi admin/).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Login, Workspace recovery, team access, mobile focus and desktop chat passed.",
  );
} finally {
  await browser.close();
}
