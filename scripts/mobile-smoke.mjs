// Use only with the local synthetic preview. No form submission or external traffic.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
const phones = [
  [320, 568, 329],
  [360, 800, 464],
  [390, 844, 490],
  [430, 932, 541],
];
try {
  for (const [width, height, short] of phones) {
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) => {
      const req = route.request();
      return req.method() === "GET" &&
        new URL(req.url()).origin === new URL(baseURL).origin &&
        !new URL(req.url()).pathname.startsWith("/api/")
        ? route.continue()
        : route.abort();
    });
    const btn = (name) =>
      page
        .getByRole("button", { name, exact: typeof name === "string" })
        .first();
    const dialog = page.getByRole("dialog");
    const resized = async (selector) => {
      const field = dialog.locator(selector).first();
      await field.focus();
      await page.setViewportSize({ width, height: short });
      await page.waitForFunction(() => {
        const active = document.activeElement;
        const rect = active.getBoundingClientRect();
        const form = active.closest("form")?.getBoundingClientRect();
        return (
          form &&
          rect.top >= form.top - 1 &&
          rect.bottom <= form.bottom + 1 &&
          form.bottom <= innerHeight
        );
      });
      const close = await dialog
        .getByRole("button", { name: "Tutup", exact: true })
        .boundingBox();
      assert(close && close.y >= 0 && close.height >= 44 && close.width >= 44);
      await page.setViewportSize({ width, height });
    };
    for (const [path, add, fields] of [
      ["/funnel", "Tambah project", ["textarea"]],
      [
        "/certifications",
        /Tambah pelatihan/,
        ["#cf-name", "#cf-issuer", "#cf-date"],
      ],
      ["/activities", "Catat aktivitas", ["textarea"]],
    ]) {
      await page.goto(path);
      await btn(add).tap();
      if (path === "/funnel")
        await dialog
          .locator("summary")
          .filter({ hasText: "Jenis Deal dan Catatan" })
          .tap();
      for (const field of fields) await resized(field);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    await btn("Buka atau tutup navigasi").tap();
    await page.getByRole("link", { name: "Funnel", exact: true }).tap();
    await page.waitForURL(/funnel/);
    await btn("Buka atau tutup navigasi").tap();
    await page.getByRole("link", { name: "Aktivitas", exact: true }).tap();
    await page.waitForURL(/activities/);
    const add = btn("Catat aktivitas");
    const text = dialog.locator("textarea");
    const resume = btn("Lanjutkan mengisi");
    const dismiss = {
      escape: () => page.keyboard.press("Escape"),
      close: () =>
        dialog.getByRole("button", { name: "Tutup", exact: true }).tap(),
      outside: () => page.touchscreen.tap(5, Math.floor(height / 2)),
      back: () => page.evaluate(() => history.back()),
    };
    for (const [path, act] of Object.entries(dismiss)) {
      for (let i = 0; i < 5; i++) {
        const draft = "Rapat " + path + i;
        await add.tap();
        await text.fill(draft);
        if ((i + phones.findIndex((p) => p[0] === width)) % 2)
          await page.waitForTimeout(100);
        await act();
        await resume.waitFor();
        await resume.tap();
        await page.waitForFunction(
          () => document.activeElement?.tagName === "TEXTAREA",
        );
        assert.equal(await text.inputValue(), draft);
        await page.keyboard.press("Escape");
        await btn("Buang perubahan").tap();
        await dialog.waitFor({ state: "hidden" });
        assert.equal(new URL(page.url()).pathname, "/activities");
      }
      console.log(width, path, "5 passed");
    }
    await add.tap();
    assert.equal(await text.inputValue(), "");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    // Focus must survive the outgoing panel's delayed close handler.
    await page.goto("/me");
    const queue = page.locator("#tindakan");
    for (const [label, key] of [
      [/Sertifikat/, "certs"],
      [/POC Lewat Batas/, "poc"],
      [/Project/, "stale"],
    ]) {
      const tab = queue.getByRole("tab", { name: label });
      await tab.tap();
      await page.waitForURL((url) => url.searchParams.get("queue") === key);
      await page.reload();
      await tab.waitFor();
      assert.equal(await tab.getAttribute("aria-selected"), "true");
      const more = queue.getByRole("button", { name: /Tampilkan semua/ });
      if (await more.isVisible()) await more.tap();
      const row = queue.locator("[data-attention-row]").last();
      const id = await row.getAttribute("data-attention-row");
      await row.tap();
      await dialog.waitFor();
      await page.goBack();
      await tab.waitFor();
      await dialog.waitFor({ state: "detached" });
      await page.waitForFunction(
        (expected) => document.activeElement?.dataset.attentionRow === expected,
        id,
      );
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      assert.equal(
        await page.evaluate(() => document.activeElement?.dataset.attentionRow),
        id,
      );
      assert.equal(await tab.getAttribute("aria-selected"), "true");
    }
    await page.goto("/dashboard?tab=report");
    const metrics = page.getByLabel("Metrik Perbandingan");
    await metrics.waitFor();
    assert.equal(await metrics.getByRole("radio").count(), 4);
    assert(
      await metrics.evaluate(
        (group) => group.scrollWidth <= group.clientWidth + 1,
      ),
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    console.log(width, "queue restoration and team metrics passed");
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
