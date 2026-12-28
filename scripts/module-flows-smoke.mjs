// Local synthetic preview only. The provider and connection test never leave the page.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  for (const width of [1366, 320]) {
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/**", (route) => route.abort());
    await page.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      width === 320 ? "dark" : "light",
    );
    const go = async (path) => {
      await page.goto(path);
      await page
        .getByText(/synthetic data/i)
        .first()
        .waitFor();
      await page.locator("main h1").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    const button = (name) => page.getByRole("button", { name, exact: true });
    const check = async (name) => {
      assert.deepEqual(errors, [], name);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        0,
        name,
      );
      if (process.env.RADAR_SHOTS)
        await page.screenshot({
          path: process.env.RADAR_SHOTS + "/" + name + width + ".png",
        });
      console.log(name, width, "OK");
    };
    await go("/activities");
    await button("Lebih lama").click();
    await page.waitForURL(/batch=1/);
    await page.getByText(/^Aktivitas 201/).waitFor();
    await check("history");
    await button("Lebih baru").click();
    await page.getByText(/^Aktivitas 1–200/).waitFor();
    await button("Lebih lama").click();
    await button("Lebih baru").waitFor();
    await page
      .getByRole("searchbox", { name: "Cari aktivitas" })
      .fill("no-results-000");
    await button("Reset filter").click();
    await button("Lebih lama").waitFor();
    assert.equal(new URL(page.url()).search, "");
    await go("/certifications");
    await page
      .getByRole("group", { name: "Ringkasan Status" })
      .getByRole("button", { name: /Terjadwal/ })
      .click();
    await page.waitForURL(/status=planned/);
    await button("Hapus filter Status Terjadwal").waitFor();
    await check("certifications");
    await go("/hoshin?year=2026&currency=USD");
    const brand = page.getByRole("searchbox", { name: "Cari brand" });
    await brand.fill("Example Cloud");
    await page.getByText(/Ringkasan 2026 mencakup 1 brand/).waitFor();
    await brand.fill("no-results-000");
    await button("Reset pencarian").waitFor();
    assert.equal(await page.getByText("Target Tahun Kalender").count(), 0);
    await button("Reset pencarian").click();
    await page.getByText("Target Tahun Kalender").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("currency"), "USD");
    await check("hoshin");
    await go("/hoshin?year=2026&plan=marketing");
    await page.getByRole("searchbox", { name: "Cari KPI" }).fill("example");
    await page.getByText(/KPI sesuai filter/).waitFor();
    await button("Reset filter").click();
    await button("Buka semua turunan").click();
    await button("Tutup semua turunan").waitFor();
    await check("marketing");
    await go("/team");
    await page.getByText("Laras Demo", { exact: true }).first().waitFor();
    await check("team");
    await go("/settings/tenants");
    await page.locator("main table a").first().click();
    await button("Tambah anggota").waitFor();
    if (width < 600) {
      await page.locator("main details summary").first().click();
      await page
        .getByRole("switch", { name: /Admin Tim/ })
        .first()
        .waitFor();
    }
    await check("membership");
    await go("/suggestions?status=new");
    await button("Tampilkan semua saran").click();
    await page.getByText("Belum ada saran.").waitFor();
    await check("suggestions");
    await go("/settings?tab=profile");
    await page
      .getByText(/demo-admin@example.invalid/)
      .first()
      .waitFor();
    await check("profile");
    await page.evaluate(() => {
      const original = window.fetch;
      let attempts = 0;
      window.fetch = async (input, init) => {
        const path = new URL(new Request(input, init).url).pathname;
        if (path === "/api/ai-providers")
          return Response.json({
            providers: [
              {
                id: "demo",
                name: "Demo",
                kind: "openai_compatible",
                model: "local",
                priority: 1,
                base_url: "https://example.invalid",
                api_key_hint: "…demo",
                updated_at: 1,
              },
            ],
            builtin: { configured: false, model: null, fallback: true },
          });
        if (path === "/api/ai-providers/demo/test")
          return ++attempts === 1
            ? Response.json({
                ok: false,
                message: "Koneksi simulasi gagal.",
                models: [],
              })
            : Response.json({
                ok: true,
                message: "Terhubung ke simulasi.",
                models: ["local"],
              });
        return original(input, init);
      };
    });
    if (width < 600) {
      await page.getByRole("combobox", { name: "Bagian Pengaturan" }).click();
      await page.getByRole("option", { name: "Integrasi" }).click();
    } else await page.getByRole("tab", { name: "Integrasi" }).click();
    await button("Kelola API & AI").click();
    await page
      .locator("main")
      .getByRole("button", { name: "Tes koneksi", exact: true })
      .click();
    await page.getByText("Koneksi simulasi gagal.").waitFor();
    await button("Coba lagi").click();
    await page.getByText("Terhubung ke simulasi.").waitFor();
    assert.equal(await page.getByText("Koneksi simulasi gagal.").count(), 0);
    await check("provider");
    await page.close();
  }
} finally {
  await browser.close();
}
