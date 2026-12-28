import assert from "node:assert/strict";
import { chromium } from "playwright";

// Synthetic preview only. Do not send chat messages.
const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL,
    reducedMotion: "reduce",
    viewport: { width: 1024, height: 850 },
  });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/funnel?q=Example", { waitUntil: "domcontentloaded" });
  await page
    .getByText(/synthetic data/i)
    .first()
    .waitFor();
  const table = page.locator(".funnel-scroll");
  const trigger = page.getByRole("button", { name: "Tanya RADAR AI" });
  const input = page.locator("#radar-ai textarea").first();
  const bounds = () =>
    table.evaluate((el) => ({
      x: el.scrollLeft,
      y: el.scrollTop,
      width: el.clientWidth,
      frozen: [...el.querySelectorAll("thead th")].filter(
        (th) => getComputedStyle(th).position === "sticky",
      ).length,
    }));
  const checkEnd = async () => {
    const ok = await table.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      const last = el
        .querySelector("thead th:last-child")
        .getBoundingClientRect();
      const right = Math.max(
        ...Array.from(el.querySelectorAll("thead th"))
          .filter((node) => getComputedStyle(node).position === "sticky")
          .map((node) => node.getBoundingClientRect().right),
      );
      return (
        last.right <= el.getBoundingClientRect().right + 1 &&
        last.left >= right - 1 &&
        document.documentElement.scrollWidth <= innerWidth
      );
    });
    assert.ok(ok, "The last column must be accessible beyond the pinned area");
  };
  const shot = async (name) => {
    if (process.env.RADAR_SHOTS)
      await page.screenshot({
        path: process.env.RADAR_SHOTS + "/" + name + ".png",
        animations: "disabled",
      });
  };
  await table.locator("tbody tr").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, expanded, docked] of [
    [1024, false, false],
    [1366, false, true],
    [1366, true, false],
    [1600, true, true],
  ]) {
    await page.setViewportSize({ width, height: 850 });
    if (width === 1366 && expanded) await page.keyboard.press("Control+b");
    await table.evaluate((el) => {
      el.scrollLeft = 122;
      el.scrollTop = 105;
    });
    const before = await bounds();
    await trigger.click();
    await input.waitFor();
    await page
      .locator(docked ? "aside#radar-ai" : '#radar-ai[role="dialog"]')
      .waitFor();
    const after = await bounds();
    assert.equal(after.width < before.width, docked);
    assert.equal(
      after.frozen,
      after.width >= 1088 ? 4 : after.width >= 768 ? 3 : 2,
    );
    assert.equal(after.x, before.x);
    assert.equal(after.y, before.y);
    if (docked) {
      await checkEnd();
      await table.evaluate((el, x) => {
        el.scrollLeft = x;
      }, before.x);
    }
    await shot("funnel-ai-" + width + (expanded ? "-expanded" : ""));
    await input.focus();
    await page.keyboard.press("Escape");
    await page.locator("#radar-ai").waitFor({ state: "hidden" });
    assert.deepEqual(await bounds(), before);
    assert.equal(new URL(page.url()).searchParams.get("q"), "Example");
    assert.equal(
      await page
        .getByLabel("Cari customer atau project", { exact: true })
        .inputValue(),
      "Example",
    );
    await checkEnd();
    console.log(width, { expanded, docked, before, after });
  }
  await page.setViewportSize({ width: 320, height: 820 });
  const cards = page.locator("main li.isolate");
  await cards.first().waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    320,
  );
  await shot("funnel-card-320");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
