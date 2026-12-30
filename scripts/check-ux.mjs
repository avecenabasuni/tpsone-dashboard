import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";

const views = [
  ["/dashboard?view=all", "Angka Utama Perusahaan"],
  ["/dashboard?view=ps", "Angka Utama PS"],
  ["/dashboard?view=tps", "Angka Utama TPS"],
  ["/dashboard?view=marketing", "Angka Utama Marketing"],
  ["/dashboard?tab=report&view=ps", "KPI Laporan"],
  ["/me", "KPI Laporan"],
  ["/funnel?q=Example", null],
  ["/renewals", "Daftar Kontrak"],
];

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
}

async function inspect(page, theme) {
  const layout = await page.evaluate(() => ({
    theme: document.documentElement.classList.contains("dark")
      ? "dark"
      : "light",
    overflow: document.documentElement.scrollWidth - innerWidth,
    mainOverflow: Array.from(document.querySelectorAll("main")).some(
      (node) => node.scrollWidth > node.clientWidth + 1,
    ),
    language: document.documentElement.lang,
    middleDot:
      document.body.textContent.includes("·") ||
      Array.from(
        document.querySelectorAll("[aria-label], [title], [placeholder]"),
      ).some((node) =>
        ["aria-label", "title", "placeholder"].some((attr) =>
          node.getAttribute(attr)?.includes("·"),
        ),
      ),
    missingAlt: document.querySelectorAll(
      "img:not([alt]):not([aria-hidden=true]):not([role=presentation]):not([role=none])",
    ).length,
    positiveTabIndex: Array.from(
      document.querySelectorAll("[tabindex]"),
    ).filter((el) => el.tabIndex > 0).length,
  }));
  assert.equal(layout.theme, theme);
  assert.equal(layout.language, "id");
  assert.ok(!layout.middleDot, "Unexpected middle dot in synthetic UI");
  assert.ok(layout.overflow <= 1, "Page overflow " + layout.overflow + "px");
  assert.ok(!layout.mainOverflow, "Main content overflow");
  assert.equal(layout.missingAlt, 0, "Missing image alternative");
  assert.equal(layout.positiveTabIndex, 0, "Positive tabindex");
  assert.equal(await page.getByRole("main").count(), 1, "Main landmark");
  for (const role of [
    "button",
    "link",
    "textbox",
    "combobox",
    "checkbox",
    "switch",
  ]) {
    const unnamed = page.getByRole(role, { name: /^\s*$/ });
    assert.equal(
      await unnamed.count(),
      0,
      "Missing accessible name for " + role,
    );
  }
}

async function checkRenewals(page) {
  await page.goto("/renewals?kind=subscription");
  const customer = page
    .getByRole("button", { name: /^Detail kontrak / })
    .first();
  await customer.waitFor();
  await page.getByRole("button", { name: "Tambah kontrak" }).click();
  const form = page.getByRole("dialog", { name: "Tambah kontrak" });
  await form.getByText(/mode pratinjau/).waitFor();
  assert.ok(
    await form.getByRole("button", { name: /Simpan kontrak/ }).isDisabled(),
  );
  await form.getByRole("button", { name: "Batal" }).click();
  await form.waitFor({ state: "hidden" });
  const headers = page.locator("main thead th");
  const selectAll = headers.first().getByRole("checkbox", {
    name: "Pilih semua kontrak di halaman ini",
  });
  await selectAll.check();
  await page.getByText("1 kontrak dipilih", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Batal pilih" }).click();
  assert.equal(await selectAll.isChecked(), false);
  assert.ok(
    await selectAll.evaluate((node) => node === document.activeElement),
  );
  assert.deepEqual(
    (await headers.allTextContents()).map((label) => label.trim()),
    [
      "",
      "Aksi",
      "PIC",
      "Customer",
      "Produk",
      "Jenis Renewal",
      "Nilai Kontrak",
      "Tanggal Mulai",
      "Tanggal Berakhir",
      "Sisa Waktu",
      "Status Renewal",
    ],
  );
  await customer.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByText("Catatan Kontrak").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await settle(page);
  assert.ok(await customer.evaluate((node) => node === document.activeElement));
  const showColumns = async () => {
    await page.getByRole("button", { name: "Pilih kolom" }).click();
    await page.getByText("Tampilkan semua kolom").click();
    await page
      .getByRole("columnheader", { name: "Terakhir Diperbarui" })
      .waitFor();
  };
  const exportCsv = async () => {
    await page.getByRole("button", { name: /Ekspor hasil/ }).click();
    const pending = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "Ekspor ke CSV" }).click();
    return readFile(await (await pending).path(), "utf8");
  };
  await showColumns();
  const csv = await exportCsv();
  assert.equal(csv.trim().split("\r\n").length, 2);
  assert.match(csv, /Nomor Kontrak/);
  assert.match(csv, /Subscription/);
  assert.doesNotMatch(csv, /Catatan Kontrak|100 lisensi/);
  await page.getByRole("button", { name: /Pilih lingkup data tim/ }).click();
  await page.getByRole("button", { name: "Semua TPS", exact: true }).click();
  await page
    .getByRole("columnheader", { name: "Nilai Kontrak" })
    .waitFor({ state: "detached" });
  await customer.waitFor();
  await showColumns();
  assert.doesNotMatch(
    await exportCsv(),
    /Nilai Kontrak|Mata Uang|Nomor Kontrak|Quotation|Distributor|DEMO-/,
  );
  await customer.click();
  const panel = page.getByRole("dialog");
  await panel.getByText("Jenis Renewal").waitFor();
  assert.doesNotMatch(
    await panel.textContent(),
    /Nilai Kontrak|Nomor Kontrak|Catatan Kontrak/,
  );
}

function budget(name, samples, limit) {
  assert.equal(samples.length, 5);
  const sorted = [...samples].sort((a, b) => a - b);
  const p75 = sorted[Math.ceil(sorted.length * 0.75) - 1];
  console.log(name, { samples, p75, limit });
  return p75 <= limit ? [] : [`${name} exceeded ${limit} ms`];
}

async function measure(page) {
  const dashboard = [];
  const filter = [];
  const panel = page.getByRole("region", {
    name: "Angka Utama PS",
    exact: true,
  });
  const teams = page.locator("#tim");
  const team = (name) => teams.getByText(name, { exact: true }).first();
  for (let i = 0; i < 5; i++) {
    await page.goto("/dashboard?view=ps", { waitUntil: "domcontentloaded" });
    await panel.waitFor();
    await settle(page);
    dashboard.push(await page.evaluate(() => Math.round(performance.now())));

    await page.locator("[data-segment=report]").click();
    await team("PS 1").waitFor();
    await page.getByRole("combobox", { name: "Divisi", exact: true }).click();
    const option = page.getByRole("option", { name: "TPS", exact: true });
    await option.waitFor();
    const start = performance.now();
    await option.click();
    await team("TPS 1").waitFor();
    await team("PS 1").waitFor({ state: "hidden" });
    await settle(page);
    filter.push(Math.round(performance.now() - start));
  }
  return [
    ...budget("Dashboard PS", dashboard, 2000),
    ...budget("Laporan Tim PS to TPS", filter, 1000),
  ];
}

const server = await preview({
  configFile: "preview/vite.config.ts",
  preview: { host: "127.0.0.1", port: 5188, strictPort: true },
});
let browser;
try {
  browser = await chromium.launch();
  const baseURL = "http://127.0.0.1:5188";
  const page = await browser.newPage({ baseURL, reducedMotion: "reduce" });
  page.setDefaultTimeout(12000);
  const failures = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.route("**/*", (route) => {
    const request = route.request();
    return new URL(request.url()).origin === baseURL &&
      request.method() === "GET"
      ? route.continue()
      : route.abort();
  });
  await page.goto("/dashboard");
  await page
    .getByText(/synthetic data/i)
    .first()
    .waitFor();
  for (const width of [320, 390, 1024, 1366]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 768 });
    for (const theme of ["dark", "light"]) {
      await page.evaluate(
        (value) => localStorage.setItem("theme", value),
        theme,
      );
      for (const [path, label] of views) {
        try {
          await page.goto(path);
          if (label) {
            await page
              .getByRole("region", { name: label, exact: true })
              .waitFor();
          } else {
            await page
              .getByRole("textbox", { name: "Cari customer atau project" })
              .waitFor();
            await page
              .getByText(/Example/)
              .filter({ visible: true })
              .first()
              .waitFor();
          }
          await settle(page);
          await inspect(page, theme);
        } catch (error) {
          failures.push([path, width, theme, error.message].join(" "));
        }
      }
    }
  }
  try {
    failures.push(...(await measure(page)));
  } catch (error) {
    failures.push(error.message);
  }
  await checkRenewals(page);
  assert.deepEqual(failures, []);
} finally {
  await browser?.close();
  await server.close();
}
