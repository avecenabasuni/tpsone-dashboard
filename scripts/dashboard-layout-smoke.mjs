// Use only with the fictional, read-only build in preview/vite.config.ts.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5188";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
const pages = [
  ["all", "Dashboard Eksekutif", "Angka Utama Perusahaan"],
  ["ps", "Dashboard PS", "Angka Utama PS"],
  ["tps", "Dashboard TPS", "Angka Utama TPS"],
  ["marketing", "Dashboard Marketing", "Angka Utama Marketing"],
  ["report", "Laporan Tim", "KPI Laporan"],
];
const failures = [];
async function scenario(name, run) {
  try {
    await run();
    console.log("PASS", name);
  } catch (error) {
    failures.push(name);
    console.error("FAIL", name, String(error).slice(0, 480));
  }
}
try {
  const page = await browser.newPage({ baseURL, reducedMotion: "reduce" });
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(45000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === new URL(baseURL).origin &&
    r.request().method() === "GET"
      ? r.continue()
      : r.abort(),
  );
  await page.goto("/dashboard");
  await page
    .getByText(/synthetic data/i)
    .first()
    .waitFor();
  const visit = async (params) => {
    await page.goto(`/dashboard?${params}`);
    await page.locator("main h1").waitFor();
    await page.evaluate(() => document.fonts.ready);
  };
  for (const [width, theme] of [
    [1366, "light"],
    [1366, "dark"],
    [1024, "light"],
    [390, "dark"],
    [390, "light"],
    [320, "light"],
  ]) {
    await page.setViewportSize({ width, height: width > 700 ? 768 : 844 });
    await page.evaluate((value) => localStorage.setItem("theme", value), theme);
    for (const [view, title, label] of pages) {
      const name = `${view}-${width}-${theme}`;
      await scenario(name, async () => {
        await visit(view === "report" ? "tab=report" : `view=${view}`);
        await page.getByRole("heading", { name: title, exact: true }).waitFor();
        const panel = page.getByRole("region", { name: label, exact: true });
        await panel.waitFor();
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const copy = await panel.textContent();
        assert.doesNotMatch(
          copy,
          /\b(?:undefined|null|NaN)\b| · |\bwon dari\b/,
        );
        if (view === "tps") {
          assert.match(copy, /Keberhasilan POC/);
          assert.match(
            copy,
            /\d+ dari \d+ POC berhasil\.|Belum ada POC yang selesai\./,
          );
        } else if (view === "marketing") {
          assert.match(copy, /Pencapaian KPI Tahunan/);
          assert.match(copy, /Capaian Q[1-4]/);
          assert.match(copy, /Status KPI Utama/);
        } else if (view === "report") {
          assert.match(copy, /Project Masuk POC/);
        }
        const layout = await panel.evaluate((node) => {
          const [left, right] = node.children;
          const a = left.getBoundingClientRect(),
            b = right.getBoundingClientRect();
          return {
            panel: node.clientWidth,
            top: a.y,
            chartTop: b.y,
            split: b.x >= a.right - 1,
            glass: getComputedStyle(node.clientWidth >= 900 ? node : left)
              .backgroundImage,
            overflow: document.documentElement.scrollWidth - innerWidth,
            theme: document.documentElement.classList.contains("dark")
              ? "dark"
              : "light",
          };
        });
        if (process.env.RADAR_SHOTS)
          await page.screenshot({
            path: `${process.env.RADAR_SHOTS}/${name}.png`,
            fullPage: true,
          });
        assert.equal(layout.theme, theme);
        assert.equal(layout.overflow, 0);
        assert.equal(layout.split, layout.panel >= 900, JSON.stringify(layout));
        assert.notEqual(layout.glass, "none");
        if (width === 390) assert.ok(layout.top < 220, JSON.stringify(layout));
        if (width === 1366)
          assert.ok(layout.chartTop < 260, JSON.stringify(layout));
        assert.deepEqual(errors.splice(0), []);
      });
    }
  }
  await page.setViewportSize({ width: 1366, height: 820 });
  await scenario("division and period", async () => {
    await visit("view=ps");
    await page
      .getByRole("region", { name: "Realisasi dan Potensi", exact: true })
      .getByRole("button", { name: /^Q4/ })
      .click();
    await page
      .getByRole("dialog")
      .getByText(/^Kurs /)
      .waitFor();
    await page.keyboard.press("Escape");
    await page.locator("[data-segment=report]").click();
    await page.locator("#tim").getByText("PS 1", { exact: true }).waitFor();
    assert.equal(
      await page.locator("#tim").getByText("TPS 1", { exact: true }).count(),
      0,
    );
    const division = page.getByRole("combobox", {
      name: "Divisi",
      exact: true,
    });
    await division.click();
    await page.getByRole("option", { name: "TPS", exact: true }).click();
    await page.locator("#tim").getByText("TPS 1", { exact: true }).waitFor();
    assert.equal(
      await page.locator("#tim").getByText("PS 1", { exact: true }).count(),
      0,
    );
    const trigger = page.getByRole("button", {
      name: /Project Perlu Diperbarui/,
    });
    await trigger.click();
    const queue = page.getByRole("dialog", {
      name: "Project Perlu Diperbarui",
    });
    const href = await queue
      .locator("a[data-attention-row]")
      .first()
      .getAttribute("href");
    assert.equal(new URL(href, baseURL).searchParams.get("team"), "tps");
    await page.keyboard.press("Escape");
    await queue.waitFor({ state: "hidden" });
    assert.ok(
      await trigger.evaluate((node) => document.activeElement === node),
    );
    await page.getByRole("button", { name: "Pilih bulan" }).click();
    await page
      .getByRole("button", { name: "Semua periode", exact: true })
      .click();
    await page.waitForURL(/month=ALL/);
    await page.getByRole("button", { name: "Pilih bulan" }).click();
    await page.getByRole("button", { name: "Bulan ini", exact: true }).click();
    await page.waitForURL((url) => !url.searchParams.has("month"));
  });
  await scenario("selected teams across divisions", async () => {
    await visit("tab=report&view=ps");
    const picker = page.getByRole("button", { name: /Pilih lingkup data tim/ });
    await picker.click();
    await page
      .getByRole("checkbox", { name: "Keluarkan PS 1 dari gabungan" })
      .click();
    await page.getByRole("checkbox", { name: "Gabungkan PS 1" }).waitFor();
    await page.keyboard.press("Escape");
    const teams = page.locator("#tim");
    await teams.getByText("PS 2", { exact: true }).waitFor();
    await teams.getByText("PS 1", { exact: true }).waitFor({ state: "hidden" });
    assert.equal(await teams.getByText("TPS 1", { exact: true }).count(), 0);
    await page.getByRole("combobox", { name: "Divisi", exact: true }).click();
    await page.getByRole("option", { name: "Gabungan", exact: true }).click();
    await teams.getByText("TPS 1", { exact: true }).waitFor();
    assert.equal(await teams.getByText("PS 1", { exact: true }).count(), 0);
    assert.equal(await teams.getByRole("listitem").count(), 5);
  });
  await scenario("members", async () => {
    await visit("tab=report");
    await page
      .getByRole("button", { name: /Lihat nilai lengkap pipeline/ })
      .click();
    const pipeline = page.getByRole("dialog", { name: "Nilai Pipeline Aktif" });
    await pipeline.getByText(/^Rp/).waitFor();
    await pipeline.getByText(/^US\$/).waitFor();
    await page.keyboard.press("Escape");
    const detail = page.locator("#rincian");
    assert.equal(await detail.locator("tbody tr").count(), 8);
    const summaryWon = page
      .locator("#ringkasan dt")
      .filter({ hasText: "Close Won" })
      .locator("..")
      .locator("[data-slot=report-number]");
    assert.equal(
      await detail.locator("tfoot td").nth(3).textContent(),
      await summaryWon.textContent(),
    );
    await detail.getByRole("button", { name: "Halaman berikutnya" }).click();
    await detail.locator('[aria-label^="Halaman 2,"]').waitFor();
    for (const label of ["Heatmap", "Tabel", "Grafik"]) {
      await detail.getByText(label, { exact: true }).first().click();
      await detail
        .getByRole("button", { name: "Halaman berikutnya" })
        .waitFor();
    }
    assert.equal(
      await page
        .locator("#tim")
        .getByText(/% dari total/)
        .count(),
      0,
    );
  });
  await scenario("mobile controls", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit("view=ps");
    await page
      .getByRole("button", { name: "Pengaturan tampilan dashboard" })
      .click();
    await page.getByText("US$", { exact: true }).first().click();
    await page.getByRole("combobox", { name: "Divisi", exact: true }).click();
    await page.getByRole("option", { name: "TPS", exact: true }).click();
    await page
      .getByRole("heading", { name: "Dashboard TPS", exact: true })
      .waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("combobox", { name: "Isi Dashboard" }).click();
    await page.getByRole("option", { name: "Laporan Tim" }).click();
    await page.locator("#tim").getByText("TPS 1", { exact: true }).waitFor();
  });
  for (const role of ["staff", "spv", "manager"])
    for (const view of ["ps", "tps", "marketing"]) {
      await scenario(`${view}-${role}`, async () => {
        await visit(`view=${view}&as=${role}`);
        const title =
          role === "staff"
            ? "Pekerjaan Saya"
            : pages
                .find(([key]) => key === view)[1]
                .replace(
                  "Dashboard ",
                  role === "spv" ? "Dashboard Tim " : "Dashboard ",
                );
        await page.getByRole("heading", { name: title, exact: true }).waitFor();
        if (view === "tps" && role === "spv") {
          for (const name of [
            "Deal Aktif",
            "POC Berjalan",
            "Deal Perlu Diperbarui",
          ]) {
            await page
              .getByRole("columnheader", { name, exact: true })
              .waitFor();
          }
        }
        if (view === "marketing" && role === "staff") {
          const empty = page.getByText(/^Belum ada KPI untuk Anda pada /);
          await empty.waitFor();
          const plan = await page
            .getByRole("link", { name: "Buka Hoshin Plan" })
            .getAttribute("href");
          assert.equal(
            new URL(plan, baseURL).searchParams.get("year"),
            (await empty.textContent()).match(/(\d{4})\.$/)?.[1],
          );
        } else {
          await page
            .getByRole("region", {
              name: pages.find(([key]) => key === view)[2],
              exact: true,
            })
            .waitFor();
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      });
    }
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
