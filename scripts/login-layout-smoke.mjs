import assert from "node:assert/strict";
import { chromium } from "playwright";

// Exercise the production bundle locally without a Google session or API.
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let auth;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://localhost") return route.abort();
    if (url.pathname === "/api/auth/sign-in/social") {
      auth = route.request().postDataJSON();
      await pending;
      return route.fulfill({ status: 403, json: { message: "Denied" } });
    }
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({ status: 401, json: {} });
    return route.fulfill({
      path:
        url.pathname === "/login" ? "dist/index.html" : `dist${url.pathname}`,
    });
  });
  const visit = async (query = "") => {
    await page.goto(`http://localhost/login${query}`);
    await page.getByRole("heading", { name: "Masuk ke RADAR" }).waitFor();
    await page.locator(".login-art svg").waitFor({ state: "attached" });
    await page.evaluate(() => document.fonts.ready);
  };
  const button = page.getByRole("button", { name: "Lanjutkan dengan Google" });
  const shot = async (name) => {
    if (process.argv[2])
      await page.screenshot({
        path: `${process.argv[2]}/${name}.png`,
        fullPage: true,
      });
  };
  await visit();
  const scene = page.locator(".login-scene");
  const checkArtwork = async (dark) => {
    const images = scene.locator("img");
    await images.evaluateAll((els) =>
      Promise.all(els.map((el) => el.decode())),
    );
    assert.deepEqual(
      await images.evaluateAll((els) =>
        els.map((el) => getComputedStyle(el).opacity),
      ),
      dark ? ["0", "1"] : ["1", "0"],
    );
  };
  await checkArtwork(false);
  const animations = () =>
    scene.evaluate((el) =>
      el.getAnimations({ subtree: true }).map((a) => a.animationName),
    );
  assert.ok((await animations()).includes("login-scan"));
  if (process.argv[2]) {
    for (const time of [1000, 3250]) {
      await scene.evaluate((el, t) => {
        for (const animation of el.getAnimations({ subtree: true })) {
          animation.currentTime = t;
        }
      }, time);
      await shot(`Motion-${time}`);
    }
  }
  await scene.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  assert.deepEqual(await animations(), []);
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [1280, 720],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    assert.equal(
      await scene.evaluate((el) => getComputedStyle(el).maskImage),
      "none",
      `The illustration should have a clean edge at ${width}px`,
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    const box = await button.boundingBox();
    assert.ok(box.y + box.height <= height);
    assert.equal(
      await page.locator(".login-caption").isVisible(),
      width >= 1024,
    );
    await shot(`Login-${width}`);
  }
  await page.evaluate(() => localStorage.setItem("theme", "system"));
  await page.emulateMedia({ colorScheme: "light" });
  await visit();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator("html.dark").waitFor();
  await scene.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  await checkArtwork(true);
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await visit("?error=not_registered&returnTo=%2Ffunnel");
  assert.deepEqual(await animations(), []);
  assert.ok(await page.locator("html.dark").count());
  await checkArtwork(true);
  await page.getByText(/Akun Anda belum terdaftar/).waitFor();
  await shot("Login-error");
  await button.click();
  await page
    .getByRole("button", { name: "Mengalihkan ke Google..." })
    .waitFor();
  assert.equal(auth.provider, "google");
  assert.equal(auth.callbackURL, "/funnel");
  release();
  await page.getByText(/Gagal memulai login Google/).waitFor();
  assert.ok(await button.isEnabled());
  if (process.argv[2]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit();
    await shot("Login-dark-mobile");
    await page.setViewportSize({ width: 1440, height: 900 });
    await visit();
    await shot("Login-dark");
  }
  assert.deepEqual(errors, []);
  console.log(
    "Login layouts, motion, reduced motion, callback, pending and failure passed",
  );
} finally {
  await browser.close();
}
