// Run only against the fictional local Vite preview. Block all network writes.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseURL = process.argv[2] ?? "http://127.0.0.1:5173";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
let failures = 0;
async function check(name, width, height, run) {
  if (process.argv[3] && !new RegExp(process.argv[3]).test(`${name}:${width}`))
    return;
  const browser = await chromium.launch();
  const p = await browser.newPage({
    baseURL,
    viewport: { width, height },
    hasTouch: width < 1024,
    colorScheme: width === 1402 ? "dark" : "light",
  });
  p.setDefaultTimeout(20000);
  p.setDefaultNavigationTimeout(45000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (r) =>
    r.request().method() === "GET" &&
    new URL(r.request().url()).origin === new URL(baseURL).origin &&
    !new URL(r.request().url()).pathname.startsWith("/api/")
      ? r.continue()
      : r.abort(),
  );
  const wait = (n) => p.waitForTimeout(n);
  const go = async (path) => {
    await p.goto(path, { waitUntil: "domcontentloaded" });
    await p
      .getByText(/synthetic data/i)
      .first()
      .waitFor();
    await p.locator("main h1").first().waitFor();
    await p.evaluate(() => document.fonts.ready);
  };
  const btn = (name) => p.getByRole("button", { name }).first();
  const dialog = p.locator('[role="dialog"][data-state=open]');
  const close = async (key = "Escape") => {
    await p.keyboard.press(key);
    await p.locator('[role="dialog"]').first().waitFor({ state: "detached" });
    await wait(60);
  };
  const focus = async (loc) =>
    assert.ok(
      await loc.evaluate((el) => el === document.activeElement),
      await p.evaluate(() => document.activeElement.outerHTML.slice(0, 150)),
    );
  const tap = (loc) => (width < 1024 ? loc.tap() : loc.click());
  try {
    await run({ p, go, wait, btn, dialog, close, focus, tap });
    assert.deepEqual(errors, []);
    console.log("PASS", name, width);
  } catch (e) {
    console.error("FAIL", name, width, e.stack.slice(0, 600));
    failures++;
  } finally {
    await browser.close();
  }
}
for (const [w, h] of [
  [1402, 876],
  [390, 844],
  [1366, 768],
]) {
  await check("paging", w, h, async ({ p, go, btn, focus, tap }) => {
    for (const path of ["/activities", "/certifications"]) {
      await go(path);
      const nav = p.locator("main nav[aria-label^=Halaman]");
      await nav.waitFor();
      const last = await nav
        .locator('button[aria-label^="Halaman "]')
        .evaluateAll((els) =>
          Math.max(...els.map((e) => Number(e.ariaLabel.split(" ")[1]) || 0)),
        );
      for (const page of [...new Set([2, last, 1])]) {
        const select = nav.locator("select");
        if (await select.isVisible()) await select.selectOption(String(page));
        else await tap(btn(new RegExp(`^Halaman ${page}$`)));
        const region = p.locator(`section[aria-label^="Halaman ${page},"]`);
        await region.waitFor();
        await focus(region);
        const top = (await region.boundingBox()).y;
        assert.ok(top >= 65 && top < h - 30, String(top));
        await p.keyboard.press("Tab");
        assert.ok(
          await region.evaluate((e) => e.contains(document.activeElement)),
          `${path} Tab returned to footer`,
        );
        assert.equal(
          Number(new URL(p.url()).searchParams.get("page") || 1),
          page,
        );
      }
      await p.goBack();
      await p.locator(`section[aria-label^="Halaman ${last},"]`).waitFor();
    }
  });
  await check("report", w, h, async ({ p, go, wait }) => {
    await go("/me");
    await p.locator("[data-slot=report-number]").first().waitFor();
    await wait(350);
    const chart = p
      .getByRole("radiogroup", { name: "Bulan pada Tren Kinerja" })
      .getByRole("radio", { checked: true });
    await chart.focus();
    await chart.evaluate((el) => {
      const cards = [...document.querySelectorAll("main [data-slot=card]")];
      const card = cards.find(
        (c) => el.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOW,
      );
      if (card)
        scrollBy(0, card.getBoundingClientRect().top - innerHeight + 52);
    });
    for (const key of [
      ...Array(17).fill("Tab"),
      ...Array(17).fill("Shift+Tab"),
    ]) {
      await p.keyboard.press(key);
      await wait(35);
      const issue = await p.evaluate(() => {
        const a = document.activeElement;
        if (!a.closest("main")) return;
        const r = a.getBoundingClientRect();
        let e = a;
        while (e) {
          if (getComputedStyle(e).opacity === "0")
            return `transparent ${a.outerHTML.slice(0, 120)}`;
          e = e.parentElement;
        }
        if (
          r.bottom <= 65 ||
          r.top >= innerHeight ||
          r.right <= 0 ||
          r.left >= innerWidth
        )
          return [r.top, r.bottom, a.outerHTML.slice(0, 140)];
      });
      assert.ok(!issue, JSON.stringify(issue));
    }
  });
  if (w !== 1366) {
    await check("period", w, h, async ({ p, go, btn, focus }) => {
      await go("/me");
      const deck = p.getByRole("region", { name: "KPI Laporan" });
      await deck.waitFor();
      // Compare settled positions, excluding the initial 6px group entrance.
      await deck.evaluate(async (node) => {
        await Promise.allSettled(node.getAnimations().map((a) => a.finished));
      });
      const before = await deck.boundingBox();
      const oldMonth = await btn(/^Pilih bulan$/).textContent();
      await p.evaluate(() => {
        const fetch = window.fetch;
        const gate = new Promise((resolve) => {
          window.releaseReport = resolve;
        });
        window.fetch = async (...args) => {
          if (
            new URL(new Request(...args).url).pathname ===
            "/api/reports/summary"
          )
            await gate;
          return fetch(...args);
        };
      });
      const prev = btn(/^Bulan sebelumnya$/);
      await prev.click();
      const status = deck.getByRole("status");
      await status.waitFor();
      const newMonth = await btn(/^Pilih bulan$/).textContent();
      assert.notEqual(newMonth, oldMonth);
      const message = await status.textContent();
      assert.ok(
        message.includes(oldMonth) && message.includes(newMonth),
        message,
      );
      assert.ok(Math.abs((await deck.boundingBox()).y - before.y) <= 2);
      await focus(prev);
      await p.evaluate(() => window.releaseReport());
      await status.waitFor({ state: "detached" });
      await focus(prev);
      assert.ok(Math.abs((await deck.boundingBox()).y - before.y) <= 2);
    });
  }
  if (w === 1366) continue;
  await check(
    "search-detail",
    w,
    h,
    async ({ p, go, btn, dialog, focus, close, tap }) => {
      await go("/activities");
      const origin = btn(/Catat aktivitas/);
      await origin.focus();
      for (const back of [true, false]) {
        await p.keyboard.press("Control+k");
        const input = dialog.getByRole("combobox");
        await input.fill("Example");
        const result = dialog
          .locator('[cmdk-item][data-value^="activity-"]')
          .first();
        await tap(result);
        const returnButton = dialog.getByRole("button", {
          name: /Kembali ke hasil/,
        });
        await returnButton.waitFor();
        if (back) {
          await tap(returnButton);
          await input.waitFor();
          assert.equal(await input.inputValue(), "Example");
          await focus(input);
        }
        await close();
        await focus(origin);
      }
    },
  );
  await check(
    "search",
    w,
    h,
    async ({ p, go, wait, btn, focus, close, dialog }) => {
      await go("/activities");
      const origin = btn(/Catat aktivitas/);
      await origin.focus();
      await p.evaluate(() => {
        const fetch = window.fetch;
        window.fetch = async (...args) => {
          const u = new URL(new Request(...args).url);
          if (u.searchParams.get("q") === "slow")
            await new Promise((r) => setTimeout(r, 1000));
          if (
            u.searchParams.get("q") === "fault" &&
            u.pathname === "/api/projects"
          )
            return Response.json({}, { status: 503 });
          return fetch(...args);
        };
      });
      await p.keyboard.press("Control+k");
      const input = dialog.getByRole("combobox");
      await input.waitFor();
      const get = async () => [
        await input.boundingBox(),
        await dialog
          .getByRole("button", { name: "Tutup", exact: true })
          .boundingBox(),
      ];
      const base = await get();
      const stable = async () => {
        for (const [i, box] of (await get()).entries()) {
          assert.ok(
            Math.abs(box.y - base[i].y) <= 2 &&
              Math.abs(box.x - base[i].x) <= 2,
            JSON.stringify([base, box]),
          );
        }
      };
      for (const q of ["Example", "fault", "slow", "zzzxq"]) {
        await input.fill(q);
        await stable();
        await wait(360);
        await stable();
        if (q === "fault") await dialog.getByText(/Gagal memuat/).waitFor();
        if (q === "Example") {
          for (let i = 0; i < 12; i++) await p.keyboard.press("ArrowDown");
          assert.ok(
            await dialog
              .locator("[cmdk-list]")
              .evaluate((e) => e.scrollTop > 0),
          );
        }
      }
      await wait(950);
      await dialog.getByText(/Tidak ada hasil/).waitFor();
      await stable();
      await p.setViewportSize({ width: w, height: 360 });
      await wait(120);
      const short = await get();
      assert.ok(short.every((b) => b.y >= 0 && b.y + b.height < 360));
      await close();
      await focus(origin);
    },
  );
  await check(
    "overlay",
    w,
    h,
    async ({ p, go, wait, btn, focus, close, dialog, tap }) => {
      await go("/activities");
      for (const name of [
        /Cari di RADAR/,
        /Notifikasi,/,
        /Catat aktivitas/,
      ]) {
        const t = btn(name);
        await tap(t);
        await dialog.waitFor();
        await close();
        await focus(t);
      }
      if (w < 768) {
        const rail = btn(/Buka atau tutup navigasi/);
        await tap(rail);
        await dialog.waitFor();
        await wait(250);
        await focus(dialog.locator("a[aria-current=page]").first());
        await close();
        await focus(rail);
      }
      const ai = btn(/Tanya RADAR AI/);
      await tap(ai);
      await p.locator("#radar-ai textarea").first().waitFor();
      await close();
      await focus(ai);
      await go("/funnel");
      const t = btn(/^Example Banking 011$/);
      const watchExit = () =>
        dialog.evaluate((el) => {
          window.badExit = false;
          new MutationObserver(() => {
            if (
              el.dataset.state === "closed" &&
              el.textContent.includes("Memuat detail project")
            )
              window.badExit = true;
          }).observe(el, { attributes: true, childList: true, subtree: true });
        });
      for (const action of [
        "escape",
        "back",
        "close",
        ...(w > 768 ? ["outside"] : []),
      ]) {
        await tap(t);
        await dialog.waitFor();
        await wait(300);
        await watchExit();
        if (action === "back") await p.goBack();
        else if (action === "close")
          await dialog
            .getByRole("button", { name: "Tutup", exact: true })
            .click();
        else if (action === "outside") await p.mouse.click(120, 240);
        else await p.keyboard.press("Escape");
        await p.locator("[role=dialog]").waitFor({ state: "detached" });
        await wait(60);
        await focus(t);
        assert.equal(await p.evaluate(() => window.badExit), false);
      }
      await go("/funnel?project=missing");
      await dialog.waitFor();
      await wait(500);
      assert.doesNotMatch(await dialog.textContent(), /Memuat detail project/);
      await watchExit();
      await close();
      assert.equal(await p.evaluate(() => window.badExit), false);
      await focus(p.locator("main h1").first());
    },
  );
  await check("disclosures", w, h, async ({ p, go, btn, tap, wait }) => {
    const toggle = async (loc) => {
      await loc.scrollIntoViewIfNeeded();
      await wait(120);
      const start = await loc.boundingBox();
      const expanded = await loc.getAttribute("aria-expanded");
      for (let i = 0; i < 2; i++) {
        if (i === 0) await tap(loc);
        else await loc.press("Enter");
        await wait(180);
        const now = await loc.boundingBox();
        assert.ok(
          Math.abs(now.x - start.x) <= 4 && Math.abs(now.y - start.y) <= 4,
          JSON.stringify([start, now]),
        );
        assert.ok(
          await loc.evaluate(
            (e) =>
              e === document.activeElement &&
              document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        );
      }
      assert.equal(await loc.getAttribute("aria-expanded"), expanded);
    };
    await go("/funnel");
    await toggle(p.locator('main button[aria-label$="grafik"]').first());
    await tap(btn(/^Example Banking 011$/));
    await wait(320);
    await toggle(
      p.locator("summary").filter({ hasText: "Rincian Deal" }).first(),
    );
    await go("/google-import");
    await toggle(p.locator("main button[aria-label*='bukti (']").first());
    await go("/team?view=diagram");
    const controls = p.locator(".org-viewport button[aria-label*='bawahan']");
    await controls.first().waitFor();
    const dewi = controls.filter({ hasText: "4 bawahan" });
    await toggle((await dewi.count()) ? dewi.first() : controls.first());
    if (w >= 1024) {
      await go("/hoshin");
      const first = p.locator("[data-segment=summary]").first();
      await first.focus();
      const y = (await p.locator("main table").first().boundingBox()).y;
      await first.press("ArrowRight");
      await p.waitForURL(/columns=monthly/);
      assert.ok(
        Math.abs(y - (await p.locator("main table").first().boundingBox()).y) <=
          4,
      );
      await p.keyboard.press("ArrowLeft");
      await p.waitForURL((url) => !url.searchParams.has("columns"));
    }
  });
}
await check("numbers", 1402, 876, async ({ p, go, btn }) => {
  await go("/me");
  const count = p
    .locator('[aria-label="KPI Laporan"] [data-slot=report-number]')
    .first();
  await count.waitFor();
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 2 });
  await p.evaluate(() => {
    const current = () =>
      document.querySelector(
        '[aria-label="KPI Laporan"] [data-slot=report-number]',
      )?.textContent;
    window.validTotals = [current()];
    window.badTotals = [];
    const read = () => {
      const value = current();
      if (value != null && !window.validTotals.includes(value))
        window.badTotals.push(value);
    };
    new MutationObserver(read).observe(document.querySelector("main"), {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const fetch = window.fetch;
    window.fetch = async (...args) => {
      const result = await fetch(...args);
      if (new URL(new Request(...args).url).pathname !== "/api/reports/summary")
        return result;
      const data = await result.json();
      if (window.testTotal != null) {
        data.kpi.projects_handled = window.testTotal;
        data.kpi.pipeline_value_idr = -123456;
      }
      window.validTotals.push(String(data.kpi.projects_handled));
      return Response.json(data);
    };
  });
  const link = (path) => p.locator(`[data-sidebar] a[href="${path}"]`).first();
  await link("/dashboard").click();
  await p.locator('[data-segment="report"]').click();
  await count.waitFor();
  assert.equal(await count.textContent(), "138");
  const role = p.getByLabel("Pratinjau Peran", { exact: true });
  for (const index of [3, 0]) {
    await role.click();
    await p.getByRole("option").nth(index).click();
    await p.waitForURL((url) =>
      index ? url.searchParams.get("as") !== null : !url.searchParams.has("as"),
    );
  }
  await link("/me").click();
  await p.waitForURL((url) => url.pathname === "/me");
  await count.waitFor();
  for (let i = 0; i < 20; i++) {
    if (i === 10) await p.emulateMedia({ reducedMotion: "reduce" });
    const n = [0, 19, 3, 84, 6][i % 5];
    await p.evaluate((v) => {
      window.testTotal = v;
    }, n);
    await btn(/^Bulan sebelumnya$/).click();
    await p.waitForFunction(
      (v) =>
        document.querySelector(
          '[aria-label="KPI Laporan"] [data-slot=report-number]',
        )?.textContent === String(v),
      n,
    );
    assert.match(await p.locator("main").textContent(), /-Rp\s*123\.456/);
    assert.equal(await p.locator(".route-progress[data-active]").count(), 0);
  }
  assert.deepEqual(await p.evaluate(() => window.badTotals), []);
});

for (const width of [1366, 390]) {
  await check(
    "reduced",
    width,
    844,
    async ({ p, go, btn, tap, wait, dialog, close, focus }) => {
      await go("/funnel");
      const project = btn(/^Example Banking 011$/);
      await project.waitFor();
      const noMotion = async () => {
        assert.deepEqual(
          await p.evaluate(() =>
            document
              .getAnimations()
              .filter((a) => a.playState === "running")
              .map((a) => a.animationName || a.transitionProperty || "running"),
          ),
          [],
        );
      };
      await p.emulateMedia({ reducedMotion: "reduce" });
      if (width > 768) {
        const current = p
          .locator('[data-sidebar] a[aria-current="page"]')
          .first();
        await current.focus();
        await p.keyboard.press("Control+b");
        await btn(/Ciutkan sidebar/).waitFor();
        await focus(current);
        await noMotion();
        const chart = btn(/Tampilkan grafik/);
        await chart.hover();
        await p.locator("[data-slot=tooltip-content]").waitFor();
        await noMotion();
        await btn(/Saran Tindak Lanjut/).hover();
        await p.locator("[data-slot=tooltip-content]").waitFor();
        await noMotion();
        await chart.click();
        await noMotion();
        await btn(/Sembunyikan grafik/).click();
      } else {
        const opener = btn(/Buka atau tutup navigasi/);
        await tap(opener);
        await dialog.waitFor();
        await noMotion();
        await close();
        await focus(opener);
      }
      await tap(project);
      await dialog.waitFor();
      await noMotion();
      await close();
      await focus(project);
      await p.keyboard.press("Control+k");
      await dialog.waitFor();
      await noMotion();
      await close();
      await go("/settings?tab=notifications");
      const thumb = p.locator("[data-slot=switch-thumb]").first();
      await thumb.waitFor();
      assert.equal(
        await thumb.evaluate((e) => getComputedStyle(e).transitionDuration),
        "0s",
      );
      await go("/me");
      await p.locator("[data-slot=report-number]").first().waitFor();
      await btn(/Bulan sebelumnya/).click();
      await wait(100);
      await noMotion();
      await p.emulateMedia({ reducedMotion: "no-preference" });
      await wait(500);
      const ai = btn(/Tanya RADAR AI/);
      assert.deepEqual(
        await ai.evaluate((button) =>
          document
            .getAnimations()
            .filter((a) => a.playState === "running")
            .map((a) => [a.animationName, button.contains(a.effect.target)]),
        ),
        [["ai-orbit", true]],
      );
      await p.emulateMedia({ reducedMotion: "reduce" });
      await noMotion();
    },
  );
}
for (const width of [1366, 390]) {
  await check("loading", width, 844, async ({ p, go, wait, tap, btn }) => {
    await go("/dashboard");
    await p.evaluate(() => {
      const fetch = window.fetch;
      window.fetch = async (...args) => {
        const path = new URL(new Request(...args).url).pathname;
        if (path === window.pendingPath) {
          await Promise.all([
            new Promise((r) => setTimeout(r, window.delay)),
            window.measurement,
          ]);
          if (window.fail)
            return Response.json(
              { error: { message: "Tidak dapat memuat data." } },
              { status: 403 },
            );
        }
        return fetch(...args);
      };
      const main = document.querySelector("main");
      window.phases = [];
      window.bars = 0;
      new MutationObserver(() => {
        const node = main.querySelector("[data-loading-list]");
        if (node && node !== window.phases.at(-1)) window.phases.push(node);
        if (document.querySelector(".route-progress[data-active]"))
          window.bars++;
      }).observe(document.body, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: ["data-active"],
      });
    });
    const navigate = async (path) => {
      if (width < 768) await tap(btn(/Buka atau tutup navigasi/));
      await tap(p.locator(`[data-sidebar] a[href="/${path}"]`).first());
      await p.waitForURL((url) => url.pathname === `/${path}`);
    };
    for (const [path, api, delay] of [
      ["funnel", "projects", 800],
      ["activities", "activities", 3000],
      ["certifications", "certifications", 800],
      ["google-import", "intelligence", 800],
    ]) {
      await p.evaluate(
        ([api, delay]) => {
          window.pendingPath = `/api/${api}`;
          window.delay = delay;
          window.phases = [];
          // Keep the response pending until geometry and semantics are sampled,
          // including on hosts that pause the browser between protocol calls.
          window.measurement = new Promise((resolve) => {
            window.measured = resolve;
          });
        },
        [api, delay],
      );
      await navigate(path);
      const row = p.locator("[data-loading-row]").first();
      await row.waitFor();
      const start = await row.boundingBox();
      const heading = await p.locator("main h1").first().boundingBox();
      assert.equal(
        await p.locator("[data-loading-list] [role=status]").count(),
        0,
      );
      assert.equal(
        await p.locator("[data-loading-list][role=status]").count(),
        1,
      );
      await p.evaluate(() => window.measured());
      await row.waitFor({ state: "detached" });
      const loaded = p
        .locator(
          path === "google-import"
            ? 'main ul[aria-label="Daftar Usulan"] > li'
            : width < 768
              ? "main ul:visible > li"
              : "main table:visible tbody tr",
        )
        .first();
      await loaded.waitFor();
      await wait(100);
      const end = await loaded.boundingBox();
      if (process.env.RADAR_SHOTS && path === "google-import")
        await p.screenshot({
          path: `${process.env.RADAR_SHOTS}/inbox-${width}.png`,
        });
      const drift = Math.abs(start.y - end.y);
      console.log("First row", path, width, start.y, end.y);
      assert.equal(await p.evaluate(() => window.phases.length), 1);
      assert.ok(
        Math.abs(
          heading.y - (await p.locator("main h1").first().boundingBox()).y,
        ) <= 8,
      );
      assert.ok(drift <= 8, `${path} row drift ${drift}`);
    }
    await navigate("activities");
    await p.locator("main section[aria-label^=Halaman]").first().waitFor();
    const search = p.getByRole("searchbox", { name: "Cari aktivitas" });
    await p.evaluate(() => {
      window.delay = 100;
      window.pendingPath = "/api/activities";
      window.fail = true;
      window.bars = 0;
    });
    await search.fill("Example");
    const retry = btn(/Coba lagi/);
    await retry.waitFor();
    assert.ok(await search.evaluate((el) => document.activeElement === el));
    await p.evaluate(() => {
      window.fail = false;
    });
    await tap(retry);
    await retry.waitFor({ state: "detached" });
    await p.locator("main section[aria-label^=Halaman]").first().waitFor();
    assert.equal(await p.evaluate(() => window.bars), 0);
  });
}
await check("interrupt", 1366, 768, async ({ p, go, dialog, wait, focus }) => {
  await go("/funnel");
  const projects = p.locator("[data-open-project]");
  await projects.first().waitFor();
  for (const delay of [50, 100, 180]) {
    const a = projects.first(),
      b = projects.nth(1);
    const title = await b.evaluate((el) => el.firstChild.textContent);
    await a.click();
    await dialog.waitFor();
    await wait(delay);
    await p.keyboard.press("Escape");
    await wait(delay);
    await b.click();
    await dialog.getByText(title, { exact: true }).first().waitFor();
    assert.equal(await dialog.count(), 1);
    await p.keyboard.press("Escape");
    await p.locator("[role=dialog]").waitFor({ state: "detached" });
    await wait(60);
    await focus(b);
    assert.equal(await p.locator(".glass-overlay").count(), 0);
    assert.ok(
      await p.evaluate(
        () =>
          !document.body.hasAttribute("data-scroll-locked") &&
          getComputedStyle(document.body).pointerEvents !== "none",
      ),
    );
  }
});

for (const reducedMotion of ["no-preference", "reduce"]) {
  await check(
    reducedMotion === "reduce" ? "rail-reduced" : "rail",
    1366,
    768,
    async ({ p, go, btn, wait }) => {
      await p.emulateMedia({ reducedMotion });
      await go("/dashboard");
      await btn(/Lebarkan sidebar/).waitFor();
      await wait(1000);
      const metrics = await p.evaluate(async () => {
        const main = document.querySelector("main");
        const toggle = document.querySelector(
          '[aria-label="Lebarkan sidebar"]',
        );
        const frame = () => new Promise((r) => requestAnimationFrame(r));
        const feedback = [],
          intervals = [],
          tasks = [],
          sizes = [];
        const monitor = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) tasks.push(Math.round(e.duration));
        });
        monitor.observe({ type: "longtask" });
        for (let i = 0; i < 20; i++) {
          await frame();
          const start = performance.now();
          const widths = new Set([main.clientWidth]);
          toggle.click();
          let previous;
          do {
            const time = await frame();
            widths.add(main.clientWidth);
            if (previous !== undefined) intervals.push(time - previous);
            else feedback.push(performance.now() - start);
            previous = time;
          } while (performance.now() - start < 220);
          sizes.push(widths.size);
        }
        monitor.disconnect();
        const p95 = (values) =>
          Math.round(
            values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1],
          );
        return {
          feedback: p95(feedback),
          frame: p95(intervals),
          longTasks: tasks,
          widths: sizes,
          idle: document
            .getAnimations()
            .filter(
              (a) =>
                a.playState === "running" &&
                a.effect.getTiming().iterations === Infinity,
            )
            .map((a) => a.animationName),
        };
      });
      console.log("Rail profile", reducedMotion, JSON.stringify(metrics));
      assert.deepEqual(
        metrics.idle,
        reducedMotion === "reduce" ? [] : ["ai-orbit"],
      );
      assert.ok(metrics.widths.every((n) => n === 2));
    },
  );
}
await check(
  "recovery",
  1366,
  768,
  async ({ p, go, btn, dialog, close, wait }) => {
    await go("/funnel");
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.evaluate(() => {
      const fetch = window.fetch;
      window.attempts = [];
      window.fetch = async (...args) => {
        const req = new Request(...args);
        const path = new URL(req.url).pathname;
        if (req.method === "GET") {
          const response = await fetch(...args);
          if (path !== "/api/projects") return response;
          // The read-only fixture has no editable deals. Enable one in memory.
          const data = await response.json();
          if (data.items.length) data.items[0].can_edit = true;
          return Response.json(data);
        }
        window.attempts.push(path);
        await new Promise((r) => setTimeout(r, 600));
        if (path === "/api/notifications/read" && window.attempts.length === 2)
          return Response.json({ ok: true });
        throw new DOMException("Timeout", "TimeoutError");
      };
    });
    await btn(/Notifikasi,/).click();
    const mark = dialog
      .getByRole("button", { name: /^Tandai dibaca:/ })
      .first();
    await mark.click();
    await mark.evaluate((e) => e.click());
    await dialog.getByRole("alert").waitFor();
    assert.equal(await p.evaluate(() => window.attempts.length), 1);
    await mark.click();
    await dialog.getByText("Notifikasi ditandai dibaca.").waitFor();
    assert.equal(await dialog.getByRole("alert").count(), 0);
    await close();
    const cell = btn(/^Ubah Distributor:/);
    await p.getByLabel("Cari customer atau project").fill("Example");
    await p.waitForURL((url) => url.searchParams.get("q") === "Example");
    await btn(/^Aksi untuk Example/).waitFor();
    await btn(/Pilih kolom/).click();
    const column = p.getByRole("menuitemcheckbox", { name: "Distributor" });
    if ((await column.getAttribute("aria-checked")) !== "true")
      await column.click();
    await p.keyboard.press("Escape");
    await cell.click();
    const editor = p.getByRole("textbox", { name: "Distributor", exact: true });
    await editor.fill("Draf uji");
    await editor.press("Enter");
    await btn(/Tinjau draf/).waitFor();
    assert.equal(await p.evaluate(() => window.attempts.length), 3);
    await btn(/Tinjau draf/).click();
    assert.equal(await editor.inputValue(), "Draf uji");
    await editor.press("Escape");
    await wait(100);
    assert.doesNotMatch(await cell.textContent(), /Draf uji/);
  },
);
await check(
  "navigation",
  1366,
  768,
  async ({ p, go, btn, dialog, wait, focus, close }) => {
    await go("/activities");
    const origin = btn(/Catat aktivitas/);
    await origin.focus();
    for (const ms of [50, 100, 180]) {
      await p.keyboard.press("Control+k");
      await dialog.getByRole("combobox").waitFor();
      await dialog.getByRole("combobox").fill("zzzxq");
      await wait(ms);
      await p.keyboard.press("Escape");
      await wait(ms);
      await p.keyboard.press("Control+k");
      await dialog.getByRole("combobox").waitFor();
      await focus(dialog.getByRole("combobox"));
      assert.equal(await dialog.getByRole("combobox").inputValue(), "");
      await close();
      await focus(origin);
    }
    await p.evaluate(() => {
      const fetch = window.fetch;
      window.fetch = async (...args) => {
        if (new URL(new Request(...args).url).pathname === "/api/projects")
          await new Promise((r) => setTimeout(r, 1800));
        return fetch(...args);
      };
      const root = document.querySelector(".motion-page");
      const first = root.firstElementChild;
      window.replayed = false;
      new MutationObserver(() => {
        if (
          !root.isConnected ||
          (root.firstElementChild !== first &&
            root.querySelector("h1")?.textContent === "Aktivitas")
        )
          window.replayed = true;
      }).observe(document.querySelector("main"), {
        childList: true,
        subtree: true,
      });
    });
    const link = (path) =>
      p.locator(`[data-sidebar] a[href="/${path}"]`).first();
    await link("funnel").click();
    await p.locator("[data-loading-list=project]").waitFor();
    await link("certifications").click();
    await p.locator("main h1").filter({ hasText: "Sertifikasi" }).waitFor();
    await p.goBack();
    await p.locator("[data-open-project]").first().waitFor();
    assert.equal(new URL(p.url()).pathname, "/funnel");
    assert.equal(await p.evaluate(() => window.replayed), false);
    await focus(p.locator("main h1").first());
  },
);
await check("surfaces", 1366, 768, async ({ p, go, btn, focus }) => {
  const duration = async (slot, ms) => {
    const surface = p
      .locator(`[data-slot="${slot}"][data-state="open"]`)
      .first();
    await surface.waitFor();
    assert.equal(
      await surface.evaluate(
        (el) => parseFloat(getComputedStyle(el).animationDuration) * 1000,
      ),
      ms,
      slot,
    );
    return surface;
  };
  for (const [path, trigger, slot, ms, overlay] of [
    ["/activities", /Catat aktivitas/, "dialog-content", 240, "dialog-overlay"],
    ["/funnel", /^Example Banking 011$/, "sheet-content", 320, "sheet-overlay"],
    ["/funnel", /Filter lainnya/, "popover-content", 180],
    ["/team", /Aksi untuk /, "dropdown-menu-content", 180],
    ["/dashboard", null, "select-content", 180],
  ]) {
    if (new URL(p.url()).pathname !== path) await go(path);
    const opener = trigger
      ? btn(trigger)
      : p.getByLabel("Pratinjau Peran", { exact: true });
    await opener.click();
    await duration(slot, ms);
    if (overlay) await duration(overlay, ms);
    await p.keyboard.press("Escape");
    await p
      .locator(`[data-slot="${slot}"]`)
      .first()
      .waitFor({ state: "detached" });
    await p.waitForFunction(() => document.activeElement !== document.body);
    await focus(opener);
  }
  await go("/settings/tenants");
  await p.locator('main a[href^="/settings/tenants/"]:visible').first().click();
  await p.waitForURL(/\/settings\/tenants\/.+/);
  await p
    .locator("main h2")
    .filter({ hasText: "Anggota Aktif" })
    .first()
    .waitFor();
  await focus(p.locator("main h1").first());
});
for (const width of [390, 1402]) {
  await check("selection", width, 876, async ({ p, go, tap }) => {
    await go("/dashboard");
    if (width < 768) {
      const picker = p.getByRole("combobox", { name: "Isi Dashboard" });
      for (const label of ["Laporan Tim", "Ringkasan"]) {
        await tap(picker);
        await tap(p.getByRole("option", { name: label, exact: true }));
        await p
          .getByRole("heading", {
            name: label === "Ringkasan" ? "Dashboard Eksekutif" : label,
            exact: true,
          })
          .waitFor();
        assert.equal(await picker.textContent(), label);
        await p.emulateMedia({ reducedMotion: "reduce" });
      }
      return;
    }
    const group = p.getByRole("radiogroup", { name: "Isi Dashboard" });
    const handle = await group.elementHandle();
    const report = group.locator('[data-segment="report"]');
    await tap(report);
    await p.waitForFunction(() =>
      document.querySelector('[data-segment="report"][data-travel]'),
    );
    assert.equal(await handle.evaluate((node) => node.isConnected), true);
    assert.equal(await report.getAttribute("aria-checked"), "true");
    assert.equal(
      await report.evaluate(
        (node) => getComputedStyle(node, "::before").animationName,
      ),
      "selection-travel",
    );
    await p.emulateMedia({ reducedMotion: "reduce" });
    const summary = group.locator('[data-segment="summary"]');
    await tap(summary);
    await p.waitForFunction(() =>
      document.querySelector('[data-segment="summary"][aria-checked="true"]'),
    );
    assert.equal(await summary.getAttribute("data-travel"), null);
    assert.equal(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
  });
}
if (failures) process.exitCode = 1;
