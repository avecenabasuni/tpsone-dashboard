import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

// Serve the built SPA and use real HTTP requests to the isolated SQLx test server.
export async function verifyBrowser(cookie, origin, base) {
  const server = await preview({
    preview: {
      host: "localhost",
      port: 5173,
      strictPort: true,
      proxy: { "/api": base },
    },
  });
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({ baseURL: origin });
    page.setDefaultTimeout(20000);
    const failures = [];
    page.on("pageerror", (e) => failures.push(e.message));
    page.on("response", (r) => {
      if (r.url().includes("/api/") && r.status() >= 400 && r.status() !== 401)
        failures.push(`${r.status()} ${r.url()}`);
    });
    await page.goto("/funnel");
    await page
      .getByRole("button", { name: "Lanjutkan dengan Google" })
      .waitFor();
    const [name, value] = cookie.split("=");
    await page
      .context()
      .addCookies([
        { name, value, url: origin, httpOnly: true, sameSite: "Lax" },
      ]);
    await page.goto("/funnel");
    await page
      .getByRole("textbox", { name: "Cari customer atau project" })
      .waitFor();
    await page
      .getByText("PT Audit", { exact: true })
      .filter({ visible: true })
      .first()
      .waitFor();
    await page.goto("/activities");
    await page.getByRole("button", { name: "Catat aktivitas" }).click();
    const dialog = page.getByRole("dialog", { name: "Catat aktivitas" });
    await dialog.getByText("Pilih tipe", { exact: true }).click();
    await page.getByRole("option", { name: "Meeting", exact: true }).click();
    const summary = `Browser smoke ${crypto.randomUUID()}`;
    await dialog.getByRole("textbox", { name: /Ringkasan/ }).fill(summary);
    const created = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith("/api/activities"),
    );
    await dialog.getByRole("button", { name: "Simpan aktivitas" }).click();
    assert.equal((await created).status(), 201);
    await dialog.waitFor({ state: "hidden" });
    await page.reload();
    await page
      .locator("body")
      .filter({ hasText: summary })
      .waitFor()
      .catch(async (e) => {
        console.error(await page.locator("body").textContent(), failures);
        throw e;
      });
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog", { name: "Pencarian Global" });
    await search.getByRole("combobox").fill(summary);
    await search.getByText(summary, { exact: true }).waitFor();
    await page.keyboard.press("Enter");
    await search.waitFor({ state: "hidden" });
    await page
      .getByRole("dialog")
      .getByText(summary, { exact: true })
      .waitFor();
    assert.deepEqual(failures, []);
    console.log(
      "Playwright passed: anonymous redirect, funnel read, persisted activity and global search",
    );
  } finally {
    await browser?.close();
    await server.close();
  }
}
