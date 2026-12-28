import assert from "node:assert/strict";
import { chromium } from "playwright";

// Only run against the synthetic preview. Writes never leave the page.
const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 1366, height: 768 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", (route) => route.abort());
  await page.goto("/funnel");
  await page
    .getByText(/synthetic data/i)
    .first()
    .waitFor();
  await page.evaluate(() => {
    const preview = window.fetch;
    window.projectWrites = [];
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (
        url.pathname === "/api/personnel" &&
        !url.searchParams.has("tenant_id")
      ) {
        const people = await (await preview(input, init)).json();
        const member = people.find((p) => p.id === "demo-person-0-1");
        const second = people.find((p) => p.id === "demo-person-1-0");
        if (member && second) {
          member.memberships.push(...second.memberships);
          member.products.push(...second.products);
          member.product_ids.push(...second.product_ids);
        }
        return Response.json(people);
      }
      if (url.pathname === "/api/projects/link-candidates") {
        const matches = url.searchParams.get("tenant_id") === "demo-team-0";
        const multiple =
          url.searchParams.get("customer_id") === "demo-customer-0-1";
        const deal = {
          id: "demo-shared",
          tenant: { id: "demo-team-2", name: "PS 1" },
          project_name: "Pilot Observability",
          products: ["Observability"],
          division: "ps",
          owner_short_name: "Fajar",
          funnel_status: "in_funnel",
          created_at: Date.UTC(2026, 11, 1),
        };
        return Response.json(
          !matches
            ? []
            : multiple
              ? [deal, { ...deal, id: "demo-other", project_name: "Rollout" }]
              : [deal],
        );
      }
      if (url.pathname === "/api/projects/partner-options") {
        const options = await (await preview(input, init)).json();
        return Response.json(options.slice(0, 1));
      }
      if (request.method === "POST" && url.pathname === "/api/projects") {
        const body = await request.json();
        window.projectWrites.push(body);
        return Response.json({
          customer: { name: "Example" },
          joined: body.link === "demo-shared",
        });
      }
      return preview(input, init);
    };
  });
  const dialog = page.getByRole("dialog");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const pick = async (field, name) => {
    await page.locator(`#pf-${field}`).click();
    await page
      .getByRole("option", { name, exact: typeof name === "string" })
      .click();
    if (field === "products") await page.keyboard.press("Escape");
  };
  const shot = async (name) => {
    assert.ok(
      await dialog
        .locator("form")
        .evaluate((form) => form.scrollWidth <= form.clientWidth),
    );
    if (process.env.RADAR_SHOTS)
      await dialog.screenshot({
        path: `${process.env.RADAR_SHOTS}/${name}.png`,
        animations: "disabled",
      });
  };
  const open = button("Tambah project");
  const save = button("Simpan project");
  const join = button("Gabung ke deal");
  const existing = dialog.getByRole("radio", { name: /Pilot Observability/ });
  const separate = dialog.getByRole("radio", { name: /Buat project baru/ });
  await open.click();
  await pick("customer", "Example Banking 001");
  await pick("products", "Observability");
  assert.equal(await dialog.locator("#pf-tenant").count(), 0);
  await pick("owner", "Raka Demo (TPS 1)");
  await existing.waitFor();
  assert.ok(await save.isDisabled());
  assert.equal(await dialog.locator("#pf-sales").count(), 0);
  await shot("match");
  await separate.check();
  await pick("sales", /Sales ERI/);
  await dialog.locator("#pf-project-name").fill("Pilot");
  await dialog
    .locator("summary")
    .filter({ hasText: "Jenis Deal dan Catatan" })
    .click();
  await dialog.locator("#pf-notes").fill("Draft");
  await existing.check();
  await join.waitFor();
  assert.equal(await dialog.locator("#pf-notes").count(), 0);
  await separate.check();
  assert.equal(await dialog.locator("#pf-notes").inputValue(), "Draft");
  await existing.check();
  await pick("customer", "Example Energy 002");
  await dialog.getByRole("radio", { name: /Rollout/ }).waitFor();
  assert.ok(await save.isDisabled());
  assert.equal(await dialog.getByRole("radio", { checked: true }).count(), 0);
  await existing.check();
  await join.click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => window.projectWrites[0]), {
    tenant_id: "demo-team-0",
    owner_id: "demo-person-0-0",
    customer_id: "demo-customer-0-1",
    product_ids: ["demo-team-0-product-0"],
    link: "demo-shared",
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await open.click();
  await pick("customer", "Example Banking 001");
  await pick("products", "Observability");
  await pick("owner", "Raka Demo (TPS 1)");
  await existing.waitFor();
  await shot("match-mobile");
  await pick("owner", "Fajar Demo (PS 1)");
  assert.equal(await dialog.locator("#pf-tenant").count(), 0);
  assert.equal(
    await dialog.locator("#pf-products").textContent(),
    "Observability",
  );
  await dialog
    .getByRole("combobox", { name: "PIC Technical (TPS)" })
    .getByText(/Raka Demo/)
    .waitFor();
  assert.ok(await save.isDisabled());
  await pick("sales", /Sales ERI/);
  await shot("create-mobile");
  await dialog.locator("summary").filter({ hasText: "Nilai" }).click();
  await dialog.locator("#pf-deal").fill("250000");
  await pick("status", "In Funnel");
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  const writes = await page.evaluate(() => window.projectWrites);
  assert.equal(writes.length, 2);
  const created = writes[1];
  assert.equal(created.owner_id, "demo-person-2-0");
  assert.deepEqual(created.partner, {
    tenant_id: "demo-team-0",
    owner_id: "demo-person-0-0",
  });
  assert.deepEqual(created.product_ids, ["demo-team-2-product-0"]);
  assert.equal(created.link, "none");
  assert.equal(created.deal_value, 250000);
  assert.equal(created.funnel_status, "in_funnel");
  assert.equal(created.sales_division_id, "demo-sales-0");
  assert.equal(created.sales_person_id, "demo-sales-0-person");
  await page.setViewportSize({ width: 1366, height: 850 });
  await button("Tambah baris").click();
  const quick = page.getByRole("form", { name: "Tambah project cepat" });
  await quick.getByText("Pilih customer", { exact: true }).click();
  await page.getByRole("option", { name: "Example Banking 001" }).click();
  await quick.getByRole("combobox", { name: "Produk" }).click();
  await page
    .getByRole("option", { name: "Observability", exact: true })
    .click();
  await quick.getByText("Pilih sales", { exact: true }).click();
  await page.getByRole("option", { name: /Sales ERI/ }).click();
  await quick.getByRole("combobox", { name: "PIC Tim Asal" }).click();
  await page.getByRole("option", { name: "Raka Demo (TPS 1)" }).click();
  await button("Buka form lengkap").click();
  await existing.waitFor();
  assert.match(
    await dialog.locator("#pf-customer").innerText(),
    /Example Banking 001/,
  );
  assert.match(
    await dialog.locator("#pf-products").innerText(),
    /Observability/,
  );
  await separate.check();
  assert.match(await dialog.locator("#pf-sales").innerText(), /Sales ERI/);
  await existing.check();
  await join.click();
  await dialog.waitFor({ state: "hidden" });
  await quick.waitFor({ state: "hidden" });
  const allWrites = await page.evaluate(() => window.projectWrites);
  assert.equal(allWrites.length, 3);
  assert.equal(allWrites[2].link, "demo-shared");
  assert.equal(allWrites[2].tenant_id, "demo-team-0");
  await page.setViewportSize({ width: 320, height: 840 });
  await open.click();
  await pick("customer", "Example Banking 001");
  await pick("products", "Cloud Platform");
  await pick("owner", /Nadia Demo \(TPS 1, TPS 2\)/);
  const team = dialog.locator("#pf-tenant");
  await team.waitFor();
  assert.equal(await team.textContent(), "Pilih tim");
  assert.ok(await save.isDisabled());
  await pick("tenant", "TPS 1");
  await existing.waitFor();
  await pick("tenant", "TPS 2");
  await existing.waitFor({ state: "hidden" });
  assert.equal(
    await dialog.locator("#pf-products").textContent(),
    "Cloud Platform",
  );
  assert.match(await dialog.locator("#pf-owner").textContent(), /Nadia Demo/);
  await pick("sales", /Sales ERI/);
  await shot("ambiguous-team");
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  const selected = await page.evaluate(() => window.projectWrites.at(-1));
  assert.equal(selected.tenant_id, "demo-team-1");
  assert.deepEqual(selected.product_ids, ["demo-team-1-product-0"]);
  assert.equal(selected.owner_id, "demo-person-0-1");
  await open.click();
  await pick("products", "Observability");
  await pick("products", "Data Protection");
  await dialog.getByText(/Tidak ada tim yang menangani semua produk/).waitFor();
  assert.ok(await save.isDisabled());
  await pick("products", "Data Protection");
  assert.equal(
    await dialog.locator("#pf-products").textContent(),
    "Observability",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Verified explicit deal choice, draft retention, team changes, automatic partner, and mocked join/create payloads.",
  );
} finally {
  await browser.close();
}
