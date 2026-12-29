import assert from "node:assert/strict";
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
  assert.deepEqual(failures, []);
} finally {
  await browser?.close();
  await server.close();
}
