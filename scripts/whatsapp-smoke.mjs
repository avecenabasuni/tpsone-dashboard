import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

// Run after npm run build. All API traffic is intercepted, including destructive actions.
const team = { id: "team", name: "TPS 1", division: "tps" };
const projects = [
  "Migrasi Cloud",
  "Implementasi CRM",
  "Modernisasi Jaringan",
].map((label, i) => ({
  id: `p${i}`,
  label,
  can_edit: true,
  tenant_id: team.id,
}));
const groups = projects.map((p, i) => ({
  group_id: `1203630000031${24 + i}@g.us`,
  project_id: p.id,
  enabled: i !== 2,
  owner_id: "owner",
  routines: [],
}));
const connection = {
  tenant_id: team.id,
  status: "enabled",
  mode: "shadow",
  interval_minutes: 15,
  window_minutes: 30,
  queued: 2,
  failed: 1,
  last_event_at: Date.now(),
  groups,
};
const me = {
  actor: {
    isAdmin: true,
    fullName: "Admin Demo",
    email: "demo@example.test",
    role: "admin",
  },
  tenants: { access: [team], selected: [team.id] },
  org: { subordinate_ids: [] },
  permissions: {},
};
const port = Number(process.env.WA_PREVIEW_PORT ?? 5198);
const server = await preview({
  preview: { host: "127.0.0.1", port, strictPort: true },
});
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1200, height: 840 },
  });
  const errors = [],
    posts = [];
  page.setDefaultTimeout(4500);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  let managed = true;
  let proposals = [];
  let status = "ABSENT";
  let linked = false;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "POST") {
      const data = route.request().postDataJSON();
      if (path.endsWith("/whatsapp/gateway")) {
        if (data.action === "connect") status = "SCAN_QR_CODE";
        return route.fulfill({
          json: {
            status,
            linked,
            ...(status === "WORKING"
              ? { account: "dummy", suffix: "0001" }
              : {}),
            ...(status === "SCAN_QR_CODE"
              ? {
                  qr: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
                }
              : {}),
            groups: [{ id: "123@g.us", name: "Proyek Demo" }],
          },
        });
      }
      if (managed && data.action === "enable") linked = true;
      posts.push(data);
      if (data.action === "disable") connection.status = "disabled";
      if (data.action === "enable") connection.status = "enabled";
      return route.fulfill({
        json: {
          accepted: 2,
          replayed: 0,
          stale: 0,
          corrected: 0,
          withdrawn: 0,
        },
      });
    }
    const json =
      {
        "/api/me": me,
        "/api/google-import/batches": { items: [] },
        "/api/google/status": { status: "connected" },
        "/api/intelligence": {
          projects,
          items: proposals,
          records: [],
          total: proposals.length,
        },
        "/api/intelligence/whatsapp": {
          available: true,
          live: true,
          managed,
          connections: managed
            ? [
                {
                  ...connection,
                  status: linked ? "enabled" : "disabled",
                  groups: [],
                },
              ]
            : [connection],
        },
      }[path] ?? {};
    return route.fulfill({ json });
  });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const tab = page.getByRole("tab", { name: "WhatsApp" });
  const checkWidth = async () =>
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
  await page.goto("/settings?tab=whatsapp");
  await click("Hubungkan WhatsApp");
  await page.getByAltText(/Kode QR/).waitFor();
  await checkWidth();
  await page.setViewportSize({ width: 375, height: 812 });
  await checkWidth();
  status = "WORKING";
  await click("Perbarui kode");
  await click("Aktifkan WhatsApp");
  await page.getByRole("combobox", { name: "Grup WhatsApp" }).click();
  await page.getByRole("option", { name: "Proyek Demo" }).click();
  await page.getByRole("combobox", { name: "Project untuk Grup" }).click();
  await page.getByRole("option").filter({ hasText: "Migrasi Cloud" }).click();
  await checkWidth();
  await click("Izinkan grup");
  await btn("Tambah grup").waitFor();
  assert.equal(posts.at(-1).group_id, "123@g.us");
  assert.equal(posts.at(-1).project_id, "p0");
  assert.equal(posts.at(-1).account, "dummy");
  assert.deepEqual(errors, []);
  console.log("Managed pairing and group selection passed");
  managed = false;
  posts.length = 0;
  await page.setViewportSize({ width: 1200, height: 840 });
  await page.goto("/google-import");
  await btn("Tambah usulan").waitFor();
  await checkWidth();
  await snapshot("inbox");
  await page.setViewportSize({ width: 375, height: 812 });
  await checkWidth();
  await snapshot("inbox-mobile");
  assert.equal(await btn("Berikutnya").count(), 0);
  const statusFilter = page.getByRole("combobox", { name: "Filter Status" });
  await statusFilter.click();
  await page.getByRole("option", { name: "Semua status" }).click();
  await click("Reset filter");
  await page.getByText("Tidak ada usulan yang perlu ditinjau").waitFor();
  assert.equal(await statusFilter.textContent(), "Perlu Ditinjau");
  await click("Tambah usulan");
  await click("Batal");
  const current = {
    customer_id: "customer-demo",
    funnel_revision: 2,
    funnel_status: "in_funnel",
    current_stage: "poc",
  };
  proposals = [
    {
      id: "proposal-demo",
      version: 1,
      project_id: "p0",
      tenant_id: team.id,
      source: "whatsapp",
      kind: "funnel_status",
      summary: "Konfirmasi komitmen customer.",
      value: "commit",
      status: "pending",
      created_at: Date.now(),
      evidence: [],
      baseline: {
        ...current,
        funnel_revision: 1,
        funnel_status: "above_funnel",
        current_stage: "presentation",
      },
      current,
      automatic: false,
    },
  ];
  await click("Muat ulang");
  const review = page.getByRole("list", { name: "Daftar Usulan" });
  for (const value of [
    "Saat Diusulkan",
    "Above Funnel",
    "Sekarang",
    "In Funnel",
    "POC",
    "Commit",
  ])
    await review.getByText(value, { exact: true }).waitFor();
  assert.ok(!(await review.textContent()).includes(" · "));
  await checkWidth();
  const postCount = posts.length;
  await page.getByRole("button", { name: /^Keputusan lain untuk/ }).click();
  await page.getByText("Pindahkan ke akhir antrean", { exact: true }).click();
  assert.equal(await btn("Setujui").count(), 0);
  await checkWidth();
  await click("Tinjau sekarang");
  assert.equal(posts.length, postCount);
  await click("Setujui");
  const dialog = page.getByRole("alertdialog", { name: "Ubah status funnel?" });
  await dialog.getByText("Commit", { exact: true }).waitFor();
  await dialog.getByText("In Funnel", { exact: true }).waitFor();
  await checkWidth();
  await dialog.getByRole("button", { name: "Batal" }).click();
  assert.equal(posts.length, postCount);
  proposals = [];
  await page.getByRole("tab", { name: "Google" }).click();
  await page.getByText("Belum ada hasil pindai").waitFor();
  await checkWidth();
  await page.setViewportSize({ width: 1200, height: 840 });
  await page.goto("/settings?tab=whatsapp");
  await page.getByRole("link", { name: "Buka Update Inbox" }).click();
  await page.waitForURL(/google-import\?tab=whatsapp/);
  await btn("Impor pesan").waitFor();
  await checkWidth();
  async function snapshot(name) {
    if (process.env.WA_PREVIEW) {
      await page.waitForTimeout(400);
      await page.addStyleTag({
        content: "[data-sonner-toaster]{visibility:hidden}",
      });
      await page.screenshot({ path: `${process.env.WA_PREVIEW}${name}.png` });
    }
  }
  await snapshot("desktop");
  await click("Proses ulang");
  const settingsLink = page.getByRole("link", { name: "Pengaturan WhatsApp" });
  await settingsLink.click();
  await click("Pengaturan WhatsApp");
  await page.getByRole("combobox", { name: "Mode Pemrosesan" }).click();
  await page.getByRole("option", { name: "Rutinitas Otomatis" }).click();
  assert.equal(await btn("Simpan mode").isDisabled(), true);
  await page
    .getByRole("checkbox", { name: /Izinkan pencatatan otomatis/ })
    .click();
  await click("Simpan mode");
  await click("Putuskan");
  await click("Batal");
  await click("Hapus bukti WhatsApp");
  await click("Batal");
  await click("Pengaturan WhatsApp");
  await click("Tambah grup");
  await page.getByLabel("ID Grup WhatsApp").fill("123-456@g.us");
  await page.getByRole("combobox", { name: "Project untuk Grup" }).click();
  await page.getByRole("option").filter({ hasText: "Migrasi Cloud" }).click();
  await click("Izinkan grup");
  await btn("Tambah grup").waitFor();
  await btn("Kelola").first().click();
  await page
    .locator("summary")
    .filter({ hasText: "Rutinitas Otomatis" })
    .first()
    .click();
  await page.getByPlaceholder("Identitas persis pengirim").first().fill("Dina");
  await page
    .getByPlaceholder(/activity \| Demo/)
    .first()
    .fill("activity | Demo");
  await click("Simpan izin rutinitas");
  await click("Cabut izin");
  await btn("Kelola").first().click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await checkWidth();
  }
  await snapshot("phone");
  await page.getByRole("link", { name: "Buka Update Inbox" }).click();
  async function start(raw) {
    await click("Impor pesan");
    assert(
      await page.getByRole("dialog").evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          style.backdropFilter.includes("blur") &&
          style.backgroundImage.includes("gradient")
        );
      }),
    );
    await page.getByRole("combobox", { name: "Grup Tujuan" }).click();
    assert.equal(await page.getByRole("option").count(), 2);
    await page.getByRole("option").first().click();
    await page
      .getByRole("textbox", { name: "Ekspor Pesan JSON atau Teks" })
      .fill(raw);
    await click("Tinjau pesan");
  }
  const raw =
    "22/12/2026, 09:32 - Dina: Uji migrasi selesai. Semua layanan sudah aktif kembali.\n22/12/2026, 09:37 - Raka: Makan siang di mana hari ini?\n22/12/2026, 09:42 - Dina: Besok kita cek hasil migrasi bersama tim infrastruktur.";
  await start(raw);
  await page.getByRole("checkbox", { name: /Saya memiliki izin/ }).waitFor();
  await click("Kembali");
  await page
    .getByRole("textbox", { name: "Ekspor Pesan JSON atau Teks" })
    .fill("format salah");
  await click("Tinjau pesan");
  await page
    .getByRole("alert")
    .filter({ hasText: /Format tidak didukung/ })
    .waitFor();
  await page
    .getByRole("textbox", { name: "Ekspor Pesan JSON atau Teks" })
    .fill(raw);
  await page.getByText("Format JSON dan Koreksi").click();
  await click("Konversi teks ke JSON");
  await page.waitForFunction(() =>
    document.querySelector("[role=dialog] textarea")?.value.startsWith("["),
  );
  await click("Tinjau pesan");
  const consent = page.getByRole("checkbox", { name: /Saya memiliki izin/ });
  await consent.click();
  await page.getByText(/Makan siang/).click();
  assert.equal(await btn("Impor 2 pesan untuk ditinjau").isDisabled(), true);
  await consent.click();
  await snapshot("review");
  assert.equal(
    posts.some((p) => p.messages),
    false,
  );
  await click("Impor 2 pesan untuk ditinjau");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(
    posts.at(-1).messages.map((m) => m.sender),
    ["Dina", "Dina"],
  );
  assert.equal(posts.at(-1).group_id, groups[0].group_id);
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.evaluate(() => window.scrollTo(0, 0));
  await snapshot("dark");
  const edits = [
    {
      id: "msg",
      sender: "Dina",
      body: "Koreksi",
      revision: 1,
      occurred_at: Date.now(),
    },
    { id: "msg", revision: 2, withdrawn: true, occurred_at: Date.now() },
  ];
  await start(JSON.stringify(edits));
  await consent.click();
  await click("Impor 2 pesan untuk ditinjau");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(posts.at(-1).messages, edits);
  await settingsLink.click();
  await click("Pengaturan WhatsApp");
  await click("Nonaktifkan");
  await click("Aktifkan");
  await page.getByRole("link", { name: "Buka Update Inbox" }).waitFor();
  assert.deepEqual(
    posts.map((p) => p.action ?? "import"),
    [
      "retry",
      "configure",
      "map",
      "routines",
      "unmap",
      "import",
      "import",
      "disable",
      "enable",
    ],
  );
  for (const [button, confirm, action] of [
    ["Putuskan", "Putuskan koneksi", "disconnect"],
    ["Hapus bukti WhatsApp", "Hapus bukti WhatsApp", "purge"],
  ]) {
    await click(button);
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: confirm })
      .click();
    await page.getByRole("alertdialog").waitFor({ state: "hidden" });
    assert.equal(posts.at(-1).action, action);
  }
  me.actor.isAdmin = false;
  await page.goto("/google-import");
  await page.getByRole("tab", { name: "Usulan" }).waitFor();
  assert.equal(await tab.count(), 0);
  assert.deepEqual(errors, []);
  console.log("WhatsApp inbox smoke passed");
} finally {
  await browser?.close();
  await server.close();
}
