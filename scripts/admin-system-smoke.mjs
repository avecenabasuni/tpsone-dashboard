import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

// Built SPA only. No real accounts, telemetry, or integration credentials.
const port = Number(process.env.SYSTEM_PREVIEW_PORT ?? 5197);
const server = await preview({
  preview: { host: "127.0.0.1", port, strictPort: true },
});
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ baseURL: `http://127.0.0.1:${port}` });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  let admin = true,
    reachable = false;
  const team = { id: "team", name: "TPS 1", division: "tps" };
  await page.route("**/api/**", (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const service = searchParams.get("service");
    const json =
      {
        "/api/me": {
          actor: {
            isAdmin: admin,
            fullName: "Admin Demo",
            email: "demo@example.test",
            role: admin ? "admin" : "staff",
          },
          tenants: { access: [team], selected: [team.id] },
          org: { subordinate_ids: [] },
          permissions: { manageAiProviders: admin },
        },
        "/api/google-import/batches": { items: [] },
        "/api/google/status": { status: "connected" },
        "/api/ai-providers": {
          providers: [],
          builtin: { configured: false, model: null, fallback: false },
        },
        "/api/intelligence/whatsapp": {
          available: true,
          live: false,
          managed: false,
          connections: [],
        },
        "/api/automation/smtp": {
          enabled: false,
          source: "database",
          revision: 0,
        },
        "/api/settings/system": {
          checkedAt: Date.now(),
          googleConfigured: true,
          postgres: true,
          backup: { state: "none", last: null },
          datadog: {
            reachable,
            lastFailure: null,
            url: "https://app.datadoghq.eu/apm/services",
          },
        },
        "/api/settings/integration-audit": {
          entries:
            service === "smtp"
              ? []
              : [
                  {
                    id: "entry",
                    service: "ai",
                    actor: "Admin Demo",
                    action: "test_connection",
                    ok: false,
                    at: Date.now(),
                    provider: "Provider".repeat(12),
                  },
                ],
          more: false,
        },
      }[pathname] ?? {};
    return route.fulfill({ json });
  });
  for (const width of [320, 1440]) {
    const fits = async () =>
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings?tab=integrations");
    const back = page.getByRole("button", { name: "Kembali ke Integrasi" });
    for (const [name, tab] of [
      ["WhatsApp", "whatsapp"],
      ["API & AI", "api"],
    ]) {
      await page.getByRole("button", { name: `Kelola ${name}` }).click();
      await page.waitForURL(`**/settings?tab=${tab}`);
      await back.waitFor();
      if (width < 1024) {
        const select = page.getByRole("combobox", {
          name: "Bagian Pengaturan",
        });
        assert.match(await select.textContent(), /Integrasi/);
        await select.click();
        assert.equal(
          await page.getByRole("option", { name, exact: true }).count(),
          0,
        );
        await page.keyboard.press("Escape");
      } else {
        assert.equal(
          await page.getByRole("tab", { name, exact: true }).count(),
          0,
        );
        await page
          .getByRole("tab", { name: "Integrasi", selected: true })
          .waitFor();
      }
      await back.click();
      await page.waitForURL("**/settings?tab=integrations");
    }
    reachable = false;
    await page.goto("/settings?tab=system");
    await page.getByText(/Agent tidak dapat dijangkau/).waitFor();
    await fits();
    reachable = true;
    await page.getByRole("button", { name: "Periksa lagi" }).click();
    await page.getByText(/Port penerima Agent/).waitFor();
    assert.equal(
      await page
        .getByRole("link", { name: "Buka Datadog" })
        .getAttribute("href"),
      "https://app.datadoghq.eu/apm/services",
    );
    await page.goto("/settings?tab=audit");
    await page.getByText("Gagal", { exact: true }).waitFor();
    await fits();
    await page.getByRole("combobox", { name: "Layanan", exact: true }).click();
    await page.getByRole("option", { name: "Email (SMTP)" }).click();
    await page.getByText("Belum ada aktivitas untuk layanan ini.").waitFor();
  }
  admin = false;
  await page.goto("/settings?tab=system");
  await page.getByRole("tab", { name: "Profil", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("tab", { name: /Status Sistem|Riwayat Audit/ })
      .count(),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Admin status, recovery, audit, filters and permissions passed at 320 and 1440 px.",
  );
} finally {
  await browser?.close();
  await server.close();
}
