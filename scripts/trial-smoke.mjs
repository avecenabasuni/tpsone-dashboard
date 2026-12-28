// Run against a local trial installation only. Never print credentials or cookies.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const state = JSON.parse(readFileSync(".radar-trial.json", "utf8"));
assert.equal(state.bind, "127.0.0.1");
const origin = `http://127.0.0.1:${state.port}`;
const login = "/api/auth/sign-in/trial";
const browser = await chromium.launch();
try {
  for (const width of [320, 1440]) {
    const page = await browser.newPage({
      baseURL: origin,
      viewport: { width, height: 850 },
    });
    const api = page.request;
    const headers = { Origin: origin };
    assert.equal((await api.get("/api/me")).status(), 401);
    assert.equal((await api.post(login, { data: {} })).status(), 403);
    assert.equal(
      (
        await api.post(login, {
          data: {},
          headers: { Origin: "https://example.org" },
        })
      ).status(),
      403,
    );
    assert.equal(
      (
        await api.post("/api/auth/sign-in/social", { data: {}, headers })
      ).status(),
      403,
    );
    await page.goto("/login");
    const password = page.getByLabel("Kata Sandi");
    await password.waitFor();
    assert.equal(await page.getByText("Lanjutkan dengan Google").count(), 0);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await password.fill("incorrect");
    await password.press("Enter");
    await page.getByText("Email atau kata sandi salah.").waitFor();
    await password.fill(state.password);
    await password.press("Enter");
    await page.waitForURL("**/dashboard");
    await page.getByText("Mode Uji Coba").first().waitFor();
    assert.equal((await api.get("/api/me")).status(), 200);
    for (const path of [
      "/api/google/test",
      "/api/automation/test-email",
      "/api/ai-providers",
    ]) {
      assert.equal((await api.post(path, { headers, data: {} })).status(), 403);
    }
    const session = (await page.context().cookies()).find(
      (cookie) => cookie.name === "radar_session",
    );
    assert(session?.httpOnly && session.sameSite === "Lax");
    const projects = await api.get("/api/projects");
    assert.equal(projects.status(), 200);
    assert.equal(
      (await projects.text()).includes("trial_store"),
      state.seed === "demo",
    );
    assert.equal(
      (await api.post("/api/auth/sign-out", { headers, data: {} })).status(),
      200,
    );
    assert.equal((await api.get("/api/me")).status(), 401);
    await page.close();
    console.log("Trial login, dashboard, projects and logout passed at", width);
  }
} finally {
  await browser.close();
}
