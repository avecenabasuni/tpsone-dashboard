import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5197";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  for (const width of [1440, 360, 320]) {
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
      colorScheme: width === 1440 ? "dark" : "light",
    });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      width === 360 ? "light" : "dark",
    );
    await page.goto("/");
    await page
      .getByText(/synthetic data/i)
      .first()
      .waitFor();
    await page
      .getByRole("button", { name: /Notifikasi,/ })
      .first()
      .click();
    const panel = page.getByRole("dialog");
    const heading = (name) => panel.getByRole("heading", { name, exact: true });
    await panel
      .getByRole("heading", {
        name: /^Lisensi Hooli kedaluwarsa [0-9]+ hari lalu$/,
      })
      .waitFor();
    assert.ok(!(await panel.textContent()).includes(" · "));
    await page.evaluate(() => document.fonts.ready);
    if (process.env.RADAR_SHOTS)
      await panel.screenshot({
        path: `${process.env.RADAR_SHOTS}/nf-${width}.png`,
      });
    assert.ok(
      await panel.evaluate((el) =>
        [el, ...el.querySelectorAll("li")].every(
          (n) => n.scrollWidth <= n.clientWidth + 1,
        ),
      ),
    );
    assert.equal(await panel.locator("h3").first().textContent(), "Mendesak");
    await panel.getByRole("button", { name: "Filter", exact: true }).click();
    await page.getByRole("menuitem", { name: "Informasi" }).click();
    await heading("Informasi").waitFor();
    assert.equal(await heading("Mendesak").count(), 0);
    await panel.getByText("Lihat rincian", { exact: true }).click();
    await panel.locator("details[open]").waitFor();
    assert.ok(
      await panel.locator("details[open]").evaluate((details) => {
        const actions = details
          .closest("li")
          .querySelector('button[title="Tunda"]');
        return (
          actions.getBoundingClientRect().top >=
          details.getBoundingClientRect().bottom - 1
        );
      }),
    );
    await panel.getByRole("button", { name: "Filter: Informasi" }).click();
    await page.getByRole("menuitem", { name: "Semua prioritas" }).click();
    await heading("Mendesak").waitFor();
    await panel.getByRole("button", { name: "Urutkan notifikasi" }).click();
    await page.getByRole("menuitem", { name: "Terbaru" }).click();
    await panel.locator("h4").first().waitFor();
    assert.match(
      await panel.locator("h4").first().textContent(),
      /Ringkasan minggu/,
    );
    await panel
      .getByRole("button", { name: /^Tunda:/ })
      .first()
      .click();
    await page.getByRole("menuitem", { name: "Besok" }).waitFor();
    await page.keyboard.press("Escape");
    await panel.getByRole("radio", { name: "Ditunda" }).click();
    await panel.getByText("Tidak ada yang ditunda").waitFor();
    await panel.getByRole("radio", { name: "Masuk" }).click();
    const globex = panel.locator("li").filter({
      has: page.getByRole("heading", {
        name: "Deal Globex melewati target close",
      }),
    });
    await globex.getByRole("button", { name: /^Lihat deal: Globex/ }).click();
    await page.waitForURL(
      (url) => url.pathname === "/funnel" && url.searchParams.has("project"),
    );
    assert.deepEqual(errors, []);
    console.log(width, "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
