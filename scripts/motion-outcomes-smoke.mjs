// Synthetic preview only: no requests may leave localhost, and all writes are intercepted
// at window.fetch because preview/mock-api.ts replaces the native fetch implementation.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
const base = new URL(baseURL);
assert.equal(base.protocol, "http:");
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname));
const browser = await chromium.launch();
const failures = [];

async function run(name, action) {
  const context = await browser.newContext({
    baseURL,
    reducedMotion: "reduce",
  });
  // Deny external traffic even if preview implementation changes.
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === base.origin &&
      ["GET", "HEAD"].includes(route.request().method())
      ? route.continue()
      : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.goto("/google-import");
    await page
      .getByText(/synthetic data/i)
      .first()
      .waitFor();
    const row = page
      .locator("li")
      .filter({ hasText: "Kirim revisi ruang lingkup uji coba ke tim teknis." })
      .first();
    await row.getByRole("button", { name: "Setujui" }).waitFor();
    await row.evaluate((node) =>
      node.setAttribute("data-outcome-test", "target"),
    );
    const target = page.locator('[data-outcome-test="target"]');
    await page.evaluate(() => {
      const previewFetch = window.fetch;
      window.outcomeRequests = [];
      window.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (request.method !== "GET" && request.method !== "HEAD") {
          if (!/^\/api\/intelligence\/[^/]+\/review$/.test(url.pathname))
            throw new Error(`Unexpected synthetic write: ${url.pathname}`);
          const body = await request.json();
          window.outcomeRequests.push(body);
          await new Promise((resolve) => setTimeout(resolve, 3000));
          if (window.outcomeRequests.length === 1)
            return Response.json(
              { error: { message: "Akses ditolak untuk pengujian." } },
              { status: 403 },
            );
          window.outcomeSuccess = {
            id: decodeURIComponent(url.pathname.split("/")[3]),
            ...body,
          };
          return Response.json({
            status: body.action === "edit" ? "pending" : "applied",
          });
        }
        const response = await previewFetch(input, init);
        if (url.pathname === "/api/intelligence" && window.outcomeSuccess) {
          const data = await response.json();
          const saved = window.outcomeSuccess;
          data.items = data.items.flatMap((item) =>
            item.id !== saved.id
              ? [item]
              : saved.action === "approve"
                ? []
                : [{ ...item, summary: saved.summary }],
          );
          return Response.json(data);
        }
        return response;
      };
    });
    await action(page, target);
    console.log(`${name}: passed`);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.error(`${name}: FAILED: ${error.message}`);
  } finally {
    await context.close();
  }
}

async function count(page, expected) {
  assert.equal(
    await page.evaluate(() => window.outcomeRequests.length),
    expected,
    "exactly one request per activation",
  );
}
async function pending(page, button) {
  const box = await button.boundingBox();
  await button.click();
  await page.waitForFunction(() => window.outcomeRequests.length === 1);
  assert.equal((await button.boundingBox()).width, box.width);
  assert.equal(await page.locator("[data-sonner-toast]").count(), 0);
  assert.equal(
    await button.isDisabled(),
    true,
    "action must acknowledge pending immediately",
  );
  // A physical repeat activation must not result in a second request.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await count(page, 1);
}
async function inlineError(row) {
  const error = row.getByRole("alert");
  await error.waitFor();
  assert.equal(
    await error.textContent(),
    "Anda tidak memiliki izin untuk tindakan ini.",
    "error must be understandable and local to the affected row",
  );
  await new Promise((resolve) => setTimeout(resolve, 4000));
  assert.equal(
    await error.isVisible(),
    true,
    "error must remain available for recovery",
  );
}

await run("Inbox decision: pending, 403, retry, success", async (page, row) => {
  const approve = row.getByRole("button", { name: "Setujui" });
  await pending(page, approve);
  await inlineError(row);
  await count(page, 1);
  await approve.click();
  await page.waitForFunction(() => window.outcomeRequests.length === 2);
  await page.waitForTimeout(3300);
  await count(page, 2);
  await row.waitFor({ state: "detached" });
  await page.waitForFunction(() =>
    document.activeElement?.closest('ul[aria-label="Daftar Usulan"] li'),
  );
  const toast = page.locator("[data-sonner-toast]");
  await toast.waitFor();
  assert.equal(await toast.count(), 1);
  assert.equal(
    await toast.evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
  );
  assert.equal(
    await page.evaluate(() =>
      window.outcomeRequests.every((r) => r.action === "approve"),
    ),
    true,
  );
});

await run(
  "Inbox edit: pending, 403, retained draft, retry, success",
  async (page, row) => {
    await row.getByRole("button", { name: "Ubah" }).click();
    const draft = row.getByRole("textbox", { name: "Ringkasan Update" });
    const value = "Draf sintetis tetap tersedia setelah gagal";
    await draft.fill(value);
    const save = row.getByRole("button", {
      name: /Simpan perubahan|Menyimpan/,
    });
    await pending(page, save);
    await inlineError(row);
    assert.equal(
      await draft.inputValue(),
      value,
      "failed save must retain the draft",
    );
    await save.click();
    await page.waitForFunction(() => window.outcomeRequests.length === 2);
    await page.waitForTimeout(3300);
    await count(page, 2);
    await row.getByText(value, { exact: true }).waitFor();
    assert.equal(
      await row.getByRole("alert").count(),
      0,
      "successful retry clears the error",
    );
    assert.deepEqual(
      await page.evaluate(() =>
        window.outcomeRequests.map((r) => [r.action, r.summary]),
      ),
      [
        ["edit", value],
        ["edit", value],
      ],
    );
  },
);

await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} outcome scenario(s) failed`);
  process.exitCode = 1;
}
