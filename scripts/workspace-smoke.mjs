import assert from "node:assert/strict";
import { chromium } from "playwright";

// Local synthetic preview only. Editable responses live inside this page.
const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    baseURL,
    locale: "en-US",
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const go = async (path) => {
    await page.goto(path);
    await page
      .getByText(/synthetic data/i)
      .first()
      .waitFor();
    await page.locator("main h1").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
  };
  const shot = async (name, element = page) => {
    assert.deepEqual(errors, [], name);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      name,
    );
    if (process.env.RADAR_SHOTS)
      await element.screenshot({
        path: `${process.env.RADAR_SHOTS}/${name}.png`,
        animations: "disabled",
      });
    console.log(name, "OK");
  };
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const glass = async (el) =>
    assert(
      await el.evaluate((node) => {
        const css = getComputedStyle(node);
        return (
          css.backdropFilter.includes("blur") &&
          css.backgroundImage.includes("gradient")
        );
      }),
    );
  await go("/activities");
  const globalSearch = btn("Pencarian Global (Ctrl K)");
  const gap = await globalSearch.evaluate(
    (el) =>
      el.nextElementSibling.getBoundingClientRect().left -
      el.getBoundingClientRect().right,
  );
  assert(
    gap >= 120 && (await globalSearch.boundingBox()).width <= 576,
    "Leave whitespace between global search and header actions on desktop",
  );
  await shot(
    "navbar",
    page.locator("header").filter({ has: globalSearch }).last(),
  );
  await page.keyboard.press("Control+k");
  const firstSuggestion = page
    .locator('[cmdk-item][data-value^="recent-"]')
    .first();
  await firstSuggestion.waitFor();
  await glass(dialog);
  await shot("suggestions", dialog);
  await firstSuggestion.click();
  await page.waitForURL(/funnel.*project=/);
  await page.getByText("Hanya Baca", { exact: true }).waitFor();
  assert.equal(await btn("Edit project").count(), 0);
  await glass(dialog);
  await shot("read-only", dialog);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.keyboard.press("Control+k");
  await page.getByText("Baru Dibuka", { exact: true }).waitFor();
  assert.equal(
    await page.locator('[cmdk-item][data-value="/activities"]').count(),
    1,
  );
  await dialog.getByRole("combobox").fill("aktiv");
  assert.equal(await firstSuggestion.count(), 0);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await go("/funnel?project=demo-project-5-0-10");
  await dialog.getByText("Tanggal Stage Terakhir").waitFor();
  await shot("open-project", dialog);
  await dialog.getByText("Rincian Deal", { exact: true }).click();
  await dialog.getByText("Sejak Stage Terakhir").waitFor();
  await dialog.getByText("Riwayat Stage", { exact: true }).click();
  await dialog.getByRole("list").last().waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await tab("Detail").click();
  await shot("open-project-phone", dialog);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await go("/activities");
  await page.evaluate(() => {
    const fetchPreview = window.fetch;
    const actor = { id: "staff", short_name: "Dimas Demo" };
    const created = {
      id: "created",
      kind: "created",
      at: Date.UTC(2026, 11, 15),
      actor,
      source: "manual",
      changes: [],
    };
    const history = [
      {
        ...created,
        id: "conversion",
        kind: "updated",
        at: Date.UTC(2026, 11, 26),
        changes: [
          { field: "deal_currency", before: "USD", after: "IDR" },
          { field: "deal_value", before: 45000, after: 702000000 },
        ],
      },
      {
        ...created,
        id: "amount",
        kind: "updated",
        at: Date.UTC(2026, 11, 25),
        changes: [{ field: "deal_value", before: 43000, after: 45000 }],
      },
      ...Array.from({ length: 7 }, (_, index) => ({
        ...created,
        id: `stage-${index}`,
        kind: "stage_changed",
        detail: "POC",
        at: Date.UTC(2026, 11, 24 - index),
        changes: [{ field: "date", before: "2026-12-14", after: "2026-12-15" }],
      })),
      created,
    ];
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (/^\/api\/projects\/demo-project-[^/]+\/history$/.test(path)) {
        return Response.json({ items: history });
      }
      if (/^\/api\/projects\/demo-project-[^/]+$/.test(path)) {
        const data = await (await fetchPreview(path)).json();
        if (request.method === "PATCH") {
          window.savedProject = await request.json();
          window.savedId = path;
          history.unshift({
            ...created,
            id: "updated",
            kind: "updated",
            at: Date.UTC(2026, 11, 27),
            changes: [
              {
                field: "notes",
                before: data.notes,
                after: window.savedProject.notes,
              },
            ],
          });
        }
        if (window.savedId === path) data.notes = window.savedProject.notes;
        return Response.json({
          ...data,
          can_edit: true,
          deal_currency: "IDR",
          deal_value: 702000000,
        });
      }
      return fetchPreview(input, init);
    };
  });
  await page.keyboard.press("Control+k");
  await firstSuggestion.click();
  await btn("Edit project").waitFor();
  await shot("editable", dialog);
  await page.setViewportSize({ width: 320, height: 860 });
  const projectTabs = dialog.getByRole("tablist", {
    name: "Informasi Project",
  });
  await dialog.locator('[role="tablist"][data-variant="default"]').waitFor();
  assert(
    await projectTabs.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
    ),
  );
  await tab("Lampiran").click();
  await page.waitForURL(/tab=attachments/);
  await tab("Detail").click();
  await page.waitForURL((url) => !url.searchParams.has("tab"));
  await shot("editable-phone", dialog);
  await page.setViewportSize({ width: 1440, height: 900 });
  await tab("Riwayat Perubahan").click();
  await dialog.getByText("Deal dibuat").waitFor();
  await tab("Detail").click();
  await btn("Edit project").click();
  await page.getByRole("heading", { name: "Edit project" }).waitFor();
  await dialog.locator("form").waitFor();
  await glass(dialog);
  await shot("edit", dialog);
  const previousNotes = await dialog.locator("#pf-notes").inputValue();
  await dialog.locator("#pf-notes").fill("Updated locally");
  await btn("Simpan perubahan").click();
  await page.getByText("Updated locally", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => window.savedProject.notes),
    "Updated locally",
  );
  await tab("Riwayat Perubahan").click();
  const history = dialog.getByRole("list", { name: "Riwayat Perubahan" });
  await history.getByText("Catatan diubah").waitFor();
  await history.getByText(previousNotes, { exact: true }).waitFor();
  await history.getByText("Updated locally", { exact: true }).waitFor();
  assert.match(await history.textContent(), /US\$\s*43\.000/);
  assert.equal(await history.getByText(/US\$\s*45\.000/).count(), 2);
  await history.getByText(/Rp\s*702\.000\.000/).waitFor();
  await shot("changes", dialog);
  await btn("Lihat perubahan sebelumnya").click();
  await history.getByText("Deal dibuat").waitFor();
  assert.equal(await history.getByRole("listitem").count(), 11);
  await btn("Edit project").click();
  await dialog.locator("#pf-notes").waitFor();
  await page.keyboard.press("Escape");
  await btn("Edit project").waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await glass(page.locator(".funnel-scroll"));
  const pinned = page.locator(".funnel-scroll tbody td.table-sticky").first();
  await pinned.hover();
  assert.ok(
    await pinned.evaluate((cell) => {
      const row = getComputedStyle(cell.closest("tr"));
      return (
        row.fontVariantNumeric === "tabular-nums" &&
        row.backgroundColor !== "rgba(0, 0, 0, 0)" &&
        row.backgroundColor === getComputedStyle(cell).backgroundColor
      );
    }),
    "Pinned cells should match the highlighted row",
  );
  await go("/settings?tab=divisions");
  const panel = page.getByRole("tabpanel").first();
  const width = await panel.evaluate((el) => el.clientWidth);
  await tab("Tim dan Anggota").click();
  await btn("Buat tim").waitFor();
  assert.equal(await panel.evaluate((el) => el.clientWidth), width);
  await shot("membership");
  await page.locator("main table a").first().click();
  await btn("Tambah anggota").waitFor();
  assert.equal(
    await tab("Tim dan Anggota").getAttribute("aria-selected"),
    "true",
  );
  assert.equal(await panel.evaluate((el) => el.clientWidth), width);
  await shot("members");
  await tab("Sales").click();
  await btn("Tambah sales").waitFor();
  await tab("Divisi Sales").click();
  await btn("Tambah divisi").waitFor();
  await page.waitForURL(/settings\?tab=divisions/);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 860 });
    for (const path of [
      "activities",
      "certifications",
      "hoshin?plan=product",
      "hoshin?plan=marketing",
    ]) {
      await go(`/${path}`);
      const input = page.getByRole("searchbox").first();
      await input.waitFor();
      if (width === 1440) assert((await input.boundingBox()).width > 450, path);
      if (path === "certifications") {
        await btn("Filter").click();
        await page
          .getByRole("combobox", { name: "Filter Masa Berlaku" })
          .waitFor();
      }
      if (path === "activities") {
        await btn("Filter").click();
        const start = page.getByLabel("Dari tanggal", { exact: true });
        await start.fill("29/02/2025");
        await start.press("Enter");
        assert.equal(await start.getAttribute("aria-invalid"), "true");
        assert.equal(new URL(page.url()).searchParams.has("from"), false);
        await start.fill("29022024");
        await page.waitForURL(/from=2024-02-29/);
        assert.equal(await start.inputValue(), "29/02/2024");
        const end = page.getByLabel("Sampai tanggal", { exact: true });
        await end.fill("31/12/2025");
        await page.waitForURL(/to=2025-12-31/);
        if (width < 1024) await btn("Selesai").click();
        await btn("Hapus filter Dari 29/02/2024").waitFor();
        await btn("Hapus filter Sampai 31/12/2025").click();
        await page.waitForURL((url) => !url.searchParams.has("to"));
        await btn("Catat aktivitas").click();
        await glass(dialog);
        const date = dialog.getByPlaceholder("dd/mm/yyyy");
        assert.match(await date.inputValue(), /^\d\d\/\d\d\/\d{4}$/);
        const original = await date.inputValue();
        await date.fill("31/04/2025");
        await btn("Simpan aktivitas").click();
        assert.equal(
          await date.evaluate((el) => el.validity.customError),
          true,
        );
        await date.fill(original);
        assert.equal(await date.evaluate((el) => el.validity.valid), true);
        await dialog
          .getByRole("combobox", { name: "Tipe", exact: true })
          .click();
        await page
          .getByText("Customer Meeting", { exact: true })
          .last()
          .waitFor();
        await page
          .getByText("Technical Discussion", { exact: true })
          .last()
          .waitFor();
        await shot(`type-${width}`);
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }
      await shot(`${path.replace("?plan=", "-")}-${width}`);
    }
    if (width < 600) {
      await go("/settings/tenants");
      await btn("Buat tim").waitFor();
      await shot(`settings-${width}`);
      await page.getByRole("combobox", { name: "Bagian Pengaturan" }).click();
      await page.getByRole("option", { name: "Profil", exact: true }).click();
      await page.waitForURL(/settings\?tab=profile/);
    }
  }
} finally {
  await browser.close();
}
