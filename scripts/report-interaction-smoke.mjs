// Only for the synthetic Vite preview built with VITE_RADAR_PERF=true.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5188";
const { hostname, origin } = new URL(baseURL);
assert.ok(["127.0.0.1", "localhost"].includes(hostname));
const browser = await chromium.launch();
try {
  for (const width of [1366, 390]) {
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const page = await browser.newPage({
        baseURL,
        viewport: { width, height: width === 390 ? 844 : 768 },
      });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (route) => {
        const request = route.request();
        const url = new URL(request.url());
        return url.origin === origin &&
          request.method() === "GET" &&
          !url.pathname.startsWith("/api/")
          ? route.continue()
          : route.abort();
      });
      let inp;
      page.on("console", async (message) => {
        if (message.type() !== "info" || !message.text().startsWith("[RADAR]"))
          return;
        const metric = await message.args()[1].jsonValue();
        if (metric.name === "INP") inp = metric.value;
      });
      await page.goto("/dashboard?tab=report&view=ps");
      await page
        .getByText(/synthetic data/i)
        .first()
        .waitFor();
      const trigger = page.getByRole("button", {
        name: /Project Perlu Diperbarui/,
      });
      await trigger.waitFor();
      await page.waitForTimeout(1000);
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.textContent.trim()),
        "Lewati navigasi",
      );
      await page.keyboard.press("Enter");
      await page.waitForTimeout(500);
      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", {
        name: "Project Perlu Diperbarui",
      });
      await dialog.waitFor();
      assert.equal(new URL(page.url()).searchParams.get("queue"), "stale");
      await page.waitForTimeout(650);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      // Allow the closing animation and web-vitals idle callback to finish.
      await page.waitForTimeout(1000);
      assert.ok(await trigger.evaluate((el) => document.activeElement === el));
      assert.ok(!new URL(page.url()).searchParams.has("queue"));
      assert.deepEqual(errors, []);
      assert.ok(
        Number.isFinite(inp),
        "No INP sample. Build preview with VITE_RADAR_PERF=true.",
      );
      samples.push(inp);
      await page.close();
    }
    console.log("Report INP (ms)", {
      width,
      samples,
      p75: [...samples].sort((a, b) => a - b)[3],
    });
  }
} finally {
  await browser.close();
}
