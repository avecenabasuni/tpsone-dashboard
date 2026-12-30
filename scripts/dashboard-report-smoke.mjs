// Run only against the read-only preview with its fictional data.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(60000);
  const summary = page.getByRole("region", { name: "Angka Utama Perusahaan" });
  const personal = page.getByRole("region", { name: "KPI Laporan" });
  const trend = page.getByRole("combobox", { name: "Metrik Tren Kinerja" });
  const visit = async (path, region) => {
    await page.goto(path);
    await page
      .getByText(/synthetic data/i)
      .first()
      .waitFor();
    await region.waitFor();
    await page.evaluate(() => document.fonts.ready);
  };
  const check = async (name) => {
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
      0,
      name,
    );
    assert.deepEqual(errors, [], name);
    if (process.env.RADAR_SHOTS)
      await page.screenshot({
        animations: "disabled",
        path: `${process.env.RADAR_SHOTS}/${name}.png`,
      });
    console.log(name, "OK");
  };
  for (const width of [1366, 390, 320, 1024]) {
    await page.setViewportSize({ width, height: width > 600 ? 768 : 844 });
    await visit("/dashboard?quarter=2026-Q3", summary);
    const chart = page.getByRole("region", { name: "Kinerja Penjualan" });
    await chart.getByText("Kinerja Penjualan 2026").waitFor();
    assert.equal(await chart.getByRole("button").count(), 4);
    await page.getByText("Nilai Naik", { exact: true }).waitFor();
    const target = summary.getByRole("button", { name: /Pencapaian Target/ });
    const t = await target.boundingBox(),
      c = await chart.boundingBox();
    assert.ok(
      (await summary.boundingBox()).width >= 900
        ? c.x >= t.x + t.width
        : c.y >= t.y + t.height,
    );
    const sheet = page.getByRole("dialog");
    const close = async () => {
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "hidden" });
    };
    const open = async (name) => {
      await summary.getByRole("button", { name }).click();
      await sheet.waitFor();
    };
    const link = async (name, param, value) => {
      const url = new URL(
        await sheet.getByRole("link", { name }).getAttribute("href"),
        baseURL,
      );
      assert.equal(url.searchParams.get(param), value);
      return url;
    };
    const wonLink = summary.getByRole("link", {
      name: /Buka Close Won di Funnel/,
    });
    const wonUrl = new URL(await wonLink.getAttribute("href"), baseURL);
    assert.equal(wonUrl.searchParams.get("funnel_status"), "won");
    assert.equal(wonUrl.searchParams.get("closed_quarter"), "2026-Q3");
    await check(`exec-${width}`);
    await chart.getByRole("button", { name: /^Q3/ }).click();
    await sheet.getByText("Forecast", { exact: true }).waitFor();
    await close();
    await open(/Pencapaian Target/);
    await link(/Close Won/, "closed_quarter", "2026-Q3");
    await close();
    for (const [label, formula] of [
      ["Forecast", /Close Won.*Commit/],
      ["Potensi Maksimum", /forecast.*In Funnel/],
    ]) {
      const hint = summary.getByRole("button", {
        name: `Cara menghitung ${label}`,
      });
      if (width === 1366) await hint.press("Enter");
      else await hint.click();
      await sheet.getByText(formula).waitFor();
      assert.equal(await sheet.getByRole("link").count(), 0);
      await close();
      assert.ok(await hint.evaluate((el) => el === document.activeElement));
    }
    await open(/^Forecast/);
    await link(/Commit/, "target_quarter", "2026-Q3");
    assert.equal(
      await sheet.getByRole("link", { name: /In Funnel/ }).count(),
      0,
    );
    await close();
    if (width < 768)
      await page
        .getByRole("button", { name: "Pengaturan tampilan dashboard" })
        .click();
    await page.getByRole("radio", { name: "US$" }).click();
    if (width < 768) await close();
    await open(/^Potensi Maksimum/);
    await link(/In Funnel/, "funnel_status", "in_funnel");
    assert.match(
      await sheet.getByRole("link", { name: /Commit/ }).textContent(),
      /US\$/,
    );
    await sheet
      .getByRole("button", {
        name: /Potensi (Surplus|Kekurangan|Sesuai Target)/,
      })
      .click();
    assert.ok((await sheet.getByRole("listitem").count()) > 0);
    await sheet.getByRole("button", { name: /Win Rate/ }).click();
    const lost = await link(/Close Lost/, "funnel_status", "lost");
    assert.equal(lost.searchParams.get("closed_quarter"), "2026-Q3");
    await check(`details-${width}`);
    await sheet.getByRole("button", { name: /Keberhasilan POC/ }).click();
    await sheet.getByText(/^Gagal /).waitFor();
    await close();
    await page.getByRole("button", { name: "Kuartal sebelumnya" }).click();
    await page
      .getByRole("combobox", { name: "Pilih kuartal" })
      .getByText("Q2 2026")
      .waitFor();
    if (width === 1366) {
      // Check that the breakdown reconciles with the KPI and that Funnel
      // actually renders the quarter's deals after navigation.
      const { insights, projects } = await page.evaluate(
        async (search) => ({
          insights: await (
            await fetch("/api/reports/insights?year=2026&quarter=3")
          ).json(),
          projects: await (await fetch(`/api/projects${search}`)).json(),
        }),
        lost.search,
      );
      const quarter = insights.quarters.find((q) => q.quarter === 3);
      for (const currency of ["idr", "usd"]) {
        const sum = (key) =>
          insights.products.reduce((n, p) => n + p[key][currency], 0);
        assert.equal(sum("target"), quarter.target[currency]);
        assert.equal(sum("won"), quarter.won[currency]);
        assert.equal(
          sum("forecast"),
          quarter.commit[currency] + quarter.in_funnel[currency],
        );
      }
      await page.getByRole("button", { name: "Kuartal berikutnya" }).click();
      await page
        .getByRole("combobox", { name: "Pilih kuartal" })
        .getByText("Q3 2026")
        .waitFor();
      await open(/Pencapaian Target/);
      await sheet.getByRole("button", { name: /Win Rate/ }).click();
      const detail = sheet.getByRole("link", { name: /Close Lost/ });
      assert.ok((await detail.textContent()).endsWith(String(projects.total)));
      await detail.click();
      await page.waitForURL(
        (url) => url.pathname === "/funnel" && url.search === lost.search,
      );
      if (projects.total) {
        assert.ok(
          projects.items.every(
            (p) =>
              p.funnel_status === "lost" && /^2026-0[789]-/.test(p.closed_on),
          ),
        );
        await page
          .getByText(projects.items[0].customer.name, { exact: true })
          .first()
          .waitFor();
      } else {
        await page.getByText("Tidak ada project yang cocok").waitFor();
      }
      await check("lost-1366");
    }
    if (width === 1366) {
      await visit("/dashboard?quarter=2026-Q4", summary);
      const q = await page.evaluate(async () => {
        const data = await (
          await fetch("/api/reports/insights?year=2026&quarter=4")
        ).json();
        return data.quarters.find((item) => item.quarter === 4);
      });
      assert.ok(q.commit.idr > 0 && q.in_funnel.idr > 0 && q.target.idr > 0);
      const projected = q.won.idr + q.commit.idr;
      for (const [name, amount] of [
        [/Pencapaian Target/, q.won.idr],
        [/^Forecast/, projected],
        [/^Potensi Maksimum/, projected + q.in_funnel.idr],
      ]) {
        await summary
          .getByRole("button", { name })
          .getByText(`${Math.round((amount / q.target.idr) * 100)}%`, {
            exact: true,
          })
          .waitFor();
      }
      await check("projection-1366");
    }
    await visit("/me?month=2026-11", personal);
    await trend.waitFor();
    await page.getByRole("button", { name: "Tahap Project" }).click();
    const stages = sheet.getByRole("list", { name: "Project per Stage" });
    await stages.waitFor();
    const stageLink = stages.getByRole("link").first();
    const stageUrl = new URL(await stageLink.getAttribute("href"), baseURL);
    assert.equal(stageUrl.pathname, "/funnel");
    assert.match(stageUrl.searchParams.get("report_filter"), /^2026-11:/);
    await close();
    await page.evaluate(() => scrollTo(0, 0));
    await check(`me-${width}`);
    for (const key of [
      "close_won",
      "win_rate",
      "pipeline_count",
      "projects_handled",
    ]) {
      await trend.selectOption(key);
      assert.equal(await trend.inputValue(), key);
      if (key === "pipeline_count")
        await page.getByText(/masih aktif hari ini. Satu project/).waitFor();
    }
    const months = page.getByRole("radiogroup", {
      name: "Bulan pada Tren Kinerja",
    });
    const radios = months.getByRole("radio");
    assert.equal(await radios.count(), 6);
    assert.ok(await radios.last().isChecked());
    await radios.nth(1).click();
    await page.keyboard.press("ArrowRight");
    assert.ok(await radios.nth(2).isChecked());
    const marker = months.locator("svg[viewBox='0 0 24 24']");
    const box = await marker.boundingBox();
    const column = await radios.nth(2).boundingBox();
    assert.ok(
      Math.abs(box.x + box.width / 2 - column.x - column.width / 2) < 1,
    );
    assert.equal(
      await months.evaluate(
        (el) =>
          el
            .getAnimations({ subtree: true })
            .filter((a) => ["left", "top"].includes(a.transitionProperty))
            .length,
      ),
      0,
    );
    await trend.scrollIntoViewIfNeeded();
    await check(`trend-${width}`);
    const productivity = page.locator("#produktivitas");
    await productivity
      .getByRole("button", { name: "Lihat tabel aktivitas mingguan" })
      .click();
    if (width < 640) {
      await sheet.locator("summary").first().click();
      await sheet.locator("dd").first().waitFor();
    } else await sheet.getByRole("table").first().waitFor();
    await close();
    if (width < 640)
      await page
        .getByRole("combobox", { name: "Periode Laporan" })
        .selectOption("all");
    else
      await page
        .getByRole("radio", { name: "Semua periode", exact: true })
        .click();
    await page.waitForURL(/month=ALL/);
    await page
      .getByText(/minggu terakhir/)
      .first()
      .waitFor();
    await check(`all-${width}`);
    if (width === 1366)
      await page.getByRole("button", { name: "Ganti tema" }).click();
  }
} finally {
  await browser.close();
}
