// Run against preview/vite.config.ts only. Synthetic, read-only checks.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 1366, height: 768 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const visit = async (path, selector = "h1") => {
    await page.goto(path);
    await page
      .getByText(/synthetic data/i)
      .first()
      .waitFor();
    await page.locator(selector).filter({ visible: true }).first().waitFor();
  };
  const check = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    assert.equal(overflow, 0, name + " overflows by " + overflow);
    assert.deepEqual(errors, [], name);
    if (process.env.RADAR_SHOTS)
      await page.screenshot({
        animations: "disabled",
        path: `${process.env.RADAR_SHOTS}/${name}.png`,
      });
    console.log(name, "OK");
  };
  await visit("/dashboard?view=ps", "[data-segment=report]");
  await page.locator("[data-segment=report]").click();
  await page
    .getByRole("heading", { name: "Laporan Tim", exact: true })
    .waitFor();
  await page.getByRole("region", { name: "KPI Laporan" }).waitFor();
  assert.equal(
    await page.getByRole("navigation", { name: "Bagian laporan" }).count(),
    0,
  );
  assert.equal(new URL(page.url()).searchParams.get("view"), "ps");
  await check("report");
  await page.locator("[data-segment=summary]").click();
  await page
    .getByRole("heading", { name: "Dashboard PS", exact: true })
    .waitFor();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog").getByRole("combobox");
  await search.fill("demo");
  await page.getByText(/Lihat semua anggota/).click();
  const person = page.locator('[cmdk-item][data-value^="person-"]').last();
  const chosen = await person.getAttribute("data-value");
  await person.click();
  await page
    .getByRole("button", { name: "Kembali ke hasil pencarian" })
    .click();
  await search.waitFor();
  assert.equal(await search.inputValue(), "demo");
  await page
    .locator('[cmdk-item][aria-selected=true][data-value="' + chosen + '"]')
    .waitFor();
  await check("search");
  await page.keyboard.press("Escape");
  await visit("/funnel?mode=kanban&funnel_status=won", "select");
  const column = page.getByLabel("Kolom Aktif");
  assert.equal(await column.inputValue(), "won");
  assert.equal(await column.locator("option").count(), 6);
  await column.selectOption("lost");
  await page.waitForURL(/column=lost/);
  assert.equal(new URL(page.url()).searchParams.get("funnel_status"), "won");
  await check("kanban");
  await page
    .getByRole("button", { name: "Tambah project", exact: true })
    .click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Control+k");
  assert.equal(await page.getByRole("dialog").count(), 1);
  assert.equal(await page.getByText("Pencarian Global").count(), 0);
  await check("editor");
  await visit("/activities?q=demo&page=2", "input[type=search]");
  const activitySearch = page.getByRole("searchbox", {
    name: "Cari aktivitas",
  });
  await activitySearch.fill("Meeting");
  await activitySearch.press("Enter");
  await page.waitForURL(/q=Meeting/);
  assert.equal(new URL(page.url()).searchParams.has("page"), false);
  await page.getByRole("button", { name: "Hapus pencarian" }).click();
  await page.waitForURL((url) => !url.searchParams.has("q"));
  await page.keyboard.press("Tab");
  const filter = page.getByRole("button", { name: "Filter", exact: true });
  assert.ok(
    await filter.evaluate((el) => {
      const style = getComputedStyle(el);
      return (
        el.matches(":focus-visible") &&
        style.outlineStyle === "solid" &&
        style.outlineWidth === "2px"
      );
    }),
    "The filter following the search field needs a visible keyboard outline",
  );
  assert.equal(
    (await filter.boundingBox()).height,
    (await activitySearch.boundingBox()).height,
  );
  await check("activities");
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
    await page.evaluate(
      (dark) => localStorage.setItem("theme", dark ? "dark" : "light"),
      width === 390,
    );
    for (const [name, path, selector] of [
      ["settings", "/settings?tab=api", "#ai-limit"],
      ["profile", "/settings?tab=profile", "main form"],
      ["projects", "/funnel", "input[aria-label='Cari customer atau project']"],
      ["team", "/team", "h1"],
      ["marketing", "/hoshin?plan=marketing", "input[type=search]"],
      ["plan", "/hoshin?plan=product", "input[type=search]"],
      [
        "whatsapp",
        "/google-import?tab=whatsapp",
        "button[aria-haspopup=dialog]",
      ],
      ["inbox", "/google-import", "[role=tabpanel]"],
      ["certifications", "/certifications", "input[type=search]"],
      ["updates", "/changelog", "summary"],
      ["dashboard", "/dashboard", "[aria-label='Isi Dashboard']"],
      ["me", "/me", "#tindakan a"],
    ]) {
      await visit(path, selector);
      if (name === "settings") {
        await page
          .getByText(/Belum siap/)
          .first()
          .waitFor();
        assert.equal(
          await page.locator("html.dark").count(),
          width === 390 ? 1 : 0,
        );
      }
      if (name === "whatsapp")
        await page.getByRole("button", { name: "Impor pesan" }).waitFor();
      const heading = page.locator("main h1").first();
      assert.equal(
        await heading.evaluate((el) => getComputedStyle(el).fontSize),
        width === 390 ? "28px" : "32px",
        name,
      );
      const scope = page.getByRole("button", {
        name: /Pilih lingkup data tim/,
      });
      assert.deepEqual(
        await scope.locator("span.truncate").evaluate((el) => ({
          size: getComputedStyle(el).fontSize,
          fits: el.scrollWidth <= el.clientWidth,
        })),
        { size: "15px", fits: true },
        name,
      );
      assert.equal(
        await heading.evaluate(
          (el) => getComputedStyle(el.closest(".page-stack")).rowGap,
        ),
        width === 390 ? "16px" : "24px",
        name,
      );
      assert.deepEqual(
        await page
          .locator(
            "main th, main td, main [data-slot=badge], main [data-loading-row]",
          )
          .evaluateAll((nodes) =>
            nodes
              .filter((el) => getComputedStyle(el).backdropFilter !== "none")
              .map((el) => el.tagName),
          ),
        [],
        name + " applies glass to individual cells, badges or placeholders",
      );
      await check(name + width);
      if (name === "me") {
        assert.equal(await heading.textContent(), "Laporan Saya");
        const tick = page
          .locator("#funnel .recharts-cartesian-axis-tick-value")
          .first();
        await tick.waitFor({ state: "attached" });
        assert.notEqual(
          await tick.evaluate((el) => getComputedStyle(el).fill),
          "rgb(102, 102, 102)",
        );
        const queue = page.locator("#tindakan");
        const rows = queue.getByRole("listitem");
        assert.equal(await rows.count(), 5);
        await queue.getByRole("button", { name: /Tampilkan semua/ }).click();
        assert.ok((await rows.count()) > 5);
        await queue.getByRole("tab", { name: /POC Lewat Batas/ }).click();
        assert.match(
          await rows.first().getByRole("link").getAttribute("href"),
          /funnel\?project=/,
        );
        await queue.getByRole("tab", { name: /Sertifikat/ }).click();
        await rows.first().getByRole("link").click();
        await page.waitForURL(/certifications\?certificate=/);
        await page
          .getByRole("dialog")
          .getByText(/Berlaku Hingga/)
          .waitFor();
        await page.goBack();
        await queue.getByRole("tab", { name: /Project/ }).click();
        await rows.first().getByRole("link").click();
        await page.waitForURL(/funnel\?project=/);
        await page
          .getByRole("dialog")
          .getByText(/Riwayat Perubahan/)
          .first()
          .waitFor();
        await check("reportDetails" + width);
      }
      if (name === "marketing") {
        const due = page
          .getByRole("button", { name: /^Isi capaian .+ [0-9]{4}$/ })
          .first();
        if (await due.count()) {
          await due.click();
          await page.getByRole("dialog", { name: /Isi capaian/ }).waitFor();
          await check("kpi" + width);
        }
      }
    }
  }
} finally {
  await browser.close();
}
