import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Papa from "papaparse";
import { chromium } from "playwright";

// Exercise the fictional, read-only preview. No requests to a deployed API.
const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name) => {
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (process.env.RADAR_SHOTS)
      await page.screenshot({
        path: `${process.env.RADAR_SHOTS}/${name}.png`,
        animations: "disabled",
      });
  };
  const select = async (role, name) => {
    await page.getByRole("combobox", { name: role, exact: true }).click();
    await page.getByRole("option", { name, exact: true }).click();
    await page
      .getByRole("button", { name: `Hapus filter ${role}: ${name}` })
      .waitFor();
  };
  await page.goto("/funnel");
  await page
    .getByText(/synthetic data/i)
    .first()
    .waitFor();
  const rows = page.locator("tbody tr");
  await rows.first().waitFor();
  const checkTargetClose = async (time) => {
    await time.waitFor();
    const [year, month] = (await time.getAttribute("datetime")).split("-");
    const quarter = `Q${Math.ceil(Number(month) / 3)}`;
    assert.equal(
      await time.locator('[data-slot="badge"]').textContent(),
      quarter,
    );
    assert.match(
      await time.locator("span").first().textContent(),
      /^[A-Z][a-z]{2,3} \d{4}$/,
    );
    const fullMonth = new Intl.DateTimeFormat("id-ID", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${year}-${month}-01T00:00:00Z`));
    const description = `${fullMonth} (${quarter} FY${year.slice(-2)})`;
    assert.equal(await time.locator(".sr-only").textContent(), description);
    return description;
  };
  const desktopTarget = rows.locator('time:has([data-slot="badge"])').first();
  const description = await checkTargetClose(desktopTarget);
  await desktopTarget.hover();
  await page.getByRole("tooltip", { name: description, exact: true }).waitFor();
  await page.mouse.move(0, 0);
  for (const role of ["PIC Technical (TPS)", "PIC Commercial (PS)"]) {
    assert.equal(
      await rows.locator(`[title^="${role}:"]`).count(),
      await rows.count(),
    );
  }
  const fields = ["Nilai Deal", "Jenis Deal", "Target Close"];
  const headers = await page.locator("thead th").allTextContents();
  for (const label of fields) assert.ok(headers.includes(label), label);
  await page
    .getByRole("button", { name: "Filter lainnya", exact: true })
    .click();
  const status = page.getByRole("combobox", {
    name: "Status Funnel",
    exact: true,
  });
  await status.waitFor();
  assert.equal(await status.textContent(), "Semua status funnel");
  await status.click();
  for (const name of ["Above Funnel", "In Funnel"])
    await page.getByRole("option", { name, exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await shot("paired-default");
  await page
    .getByRole("button", { name: "Tambah project", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Tambah project",
    exact: true,
  });
  await dialog.waitFor();
  const section = dialog.getByText("Nilai, Target Close, Stage, dan Status", {
    exact: true,
  });
  const monthInput = dialog.locator("#pf-target-close");
  if (!(await monthInput.isVisible())) await section.click();
  const quarterBadge = monthInput.locator("..").locator('[data-slot="badge"]');
  for (const [month, quarter] of [
    ["03", "Q1"],
    ["04", "Q2"],
    ["07", "Q3"],
    ["10", "Q4"],
  ]) {
    await monthInput.fill(`2027-${month}`);
    await quarterBadge.filter({ hasText: quarter }).waitFor();
    assert.equal(await quarterBadge.textContent(), quarter);
  }
  await monthInput.fill("");
  await quarterBadge.waitFor({ state: "detached" });
  await section.click();
  assert.equal(
    await dialog.locator("#pf-customer").textContent(),
    "Pilih customer",
  );
  const labels = await dialog.locator("label").allTextContents();
  for (const label of [
    ...fields,
    "Nama Project",
    "Status Funnel",
    "Divisi Sales",
  ])
    assert.ok(labels.includes(label), label);
  await page.locator("#pf-customer").click();
  await page.getByRole("option", { name: "Example Banking 001" }).click();
  await page.locator("#pf-products").click();
  await page.getByRole("option", { name: "Observability" }).click();
  await page.keyboard.press("Escape");
  await page.locator("#pf-owner").click();
  await page.getByRole("option", { name: "Raka Demo" }).click();
  assert.match(
    await page.locator("#pf-products").textContent(),
    /Observability/,
  );
  const partner = page.getByRole("combobox", { name: "PIC Commercial (PS)" });
  const save = page.getByRole("button", {
    name: "Simpan project",
    exact: true,
  });
  await partner.waitFor();
  assert.equal(await save.isDisabled(), true);
  await partner.click();
  await page.getByRole("option", { name: "Fajar Demo (PS 1)" }).click();
  assert.equal(await save.isDisabled(), true);
  await page.locator("#pf-sales").click();
  await page.getByRole("option", { name: /Sales ERI/ }).click();
  assert.equal(await page.locator("#pf-division").textContent(), "ERI");
  await page.waitForFunction(
    () => !document.querySelector('button[form="project-form"]').disabled,
  );
  assert.equal(await save.isEnabled(), true);
  await shot("paired-create");
  await page.goto("/funnel");
  await rows.first().waitFor();
  await select("TPS", "Alex");
  await select("PS", "Fajar");
  const matches = (item) =>
    item.locator('[title^="PIC Commercial (PS): Fajar Demo"]');
  await matches(rows.first()).waitFor();
  const count = await rows.count();
  assert.ok(count > 0 && count < 50);
  assert.equal(await matches(rows).count(), count);
  assert.equal(
    await rows.locator('[title^="PIC Technical (TPS): Alex Demo"]').count(),
    count,
  );
  await shot("shared-table");
  const url = page.url();
  await page.getByRole("button", { name: "Impor dan ekspor" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Ekspor ke CSV" }).click();
  const csv = await readFile(await (await download).path(), "utf8");
  const { data, errors: parseErrors } = Papa.parse(csv, {
    header: true,
    skipEmptyLines: true,
  });
  assert.deepEqual(parseErrors, []);
  assert.equal(data.length, count);
  assert.ok(
    data.every(
      (r) =>
        r["TPS · Teknis"] === "Alex Demo" &&
        r["PS · Komersial"] === "Fajar Demo",
    ),
  );
  await rows.first().locator("[data-open-project]").click();
  const summary = page.getByRole("region", { name: "Ringkasan Project" });
  for (const name of [
    "PIC Technical (TPS)",
    "Alex Demo",
    "PIC Commercial (PS)",
    "Fajar Demo",
  ])
    await summary.getByText(name).waitFor();
  await shot("shared-detail");
  await page.keyboard.press("Escape");
  await page.locator('[aria-label="Kanban"]').click();
  const cards = page.locator("main section[aria-label$=' deal'] li");
  await matches(cards.first()).waitFor();
  assert.equal(await matches(cards).count(), count);
  await shot("shared-kanban");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  const mobile = page.locator("main li.isolate");
  await matches(mobile.first()).waitFor();
  assert.equal(await matches(mobile).count(), Math.min(count, 10));
  const role = mobile.first().getByText("TPS", { exact: true });
  assert.ok(
    await role.evaluate(
      (el) =>
        el.offsetHeight <=
        Math.ceil(Number.parseFloat(getComputedStyle(el).lineHeight)),
    ),
  );
  await shot("shared-mobile");
  // The selected pair can have no closing dates. Include dated deals as well.
  await page.goto("/funnel");
  await mobile
    .locator("dt")
    .filter({ hasText: /^Target Close$/ })
    .first()
    .waitFor();
  const mobileLabels = await mobile.locator("dt").allTextContents();
  for (const label of fields) assert.ok(mobileLabels.includes(label), label);
  for (const card of await mobile.all()) {
    assert.deepEqual(await card.locator("dt").allTextContents(), [
      "Nilai Deal",
      "Target Close",
      "Jenis Deal",
      "Terakhir Diperbarui",
    ]);
  }
  const closeDate = mobile.locator("dd:has(time)").first();
  await checkTargetClose(closeDate.locator("time"));
  const search = page.getByLabel("Cari customer atau project", { exact: true });
  await search.fill("radar-no-such-customer-4097");
  const empty = page.getByText("Tidak ada project yang cocok", { exact: true });
  await empty.waitFor();
  await empty
    .locator("..")
    .getByRole("button", { name: "Reset filter" })
    .click();
  await mobile.first().waitFor();
  assert.equal(await search.inputValue(), "");
  assert.equal(new URL(page.url()).searchParams.has("q"), false);
  assert.deepEqual(errors, []);
  console.log(
    `Verified ${count} shared deals in table, Kanban and CSV, both PICs in detail and mobile cards.`,
  );
} finally {
  await browser.close();
}
