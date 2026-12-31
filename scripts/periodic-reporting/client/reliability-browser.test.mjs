// Export readiness and account changes in the browser (synthetic mock only).
import test from "node:test";
import assert from "node:assert/strict";
import { startServer, launch, openApp, TOKEN_A } from "./harness.mjs";

let server, base, browser;
test.before(async () => { ({ server, base } = await startServer()); browser = await launch(); });
test.after(async () => { await browser?.close(); server?.close(); });
const mockOptions = { final: true, ind: true, supply: {} };
const open = async (extra = {}, more = {}) => { const app = await openApp(browser, base, { open: true, mockOptions: { ...mockOptions, ...extra }, ...more }); app.page.setDefaultTimeout(8000); return app; };
const calls = (app, key) => app.mock.st.calls.filter((c) => (key === "doc" ? c.name === "ei_periodic_report_document_v1" : c.name === "ei_periodic_report_section_v1" && c.args.p_section === "material_quantities")).length;
const shown = (p) => p.waitForSelector(".pr-lens .pr-doc");
const enabled = (p, act) => p.locator(`.pr-lens [data-act="${act}"]`).isEnabled();
const ready = (p) => p.waitForFunction(() => ["share-image", "pdf"].every((a) => document.querySelector(`.pr-lens [data-act="${a}"]`)?.disabled === false), null, { timeout: 15000 });
const reply = (status, code, message) => ({ status, text: JSON.stringify({ code, message }) });

test("the report shows while the exports wait, the wait is stated, and both buttons work as soon as the one quantities read ends", { timeout: 60000 }, async () => {
  const app = await open({ quantityDelayMs: 1500 }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p);
  assert.match(await p.locator('[data-export="preparing"]').innerText(), /Report ready\. Reading indent coverage for the exports/);
  assert.equal(await enabled(p, "pdf"), false); assert.equal(await enabled(p, "share-image"), false);
  await ready(p);
  assert.equal(await p.locator("[data-export]").count(), 0);
  assert.equal(calls(app, "doc"), 1); assert.equal(calls(app, "qty"), 1);
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click('[data-act="pdf"]')]); assert.match(dl.suggestedFilename(), /\.pdf$/);
  assert.equal(calls(app, "doc"), 1); assert.equal(calls(app, "qty"), 1, "an export reads nothing");
  assert.deepEqual(app.errors.filter((e) => /periodic/i.test(e)), []); await app.close();
});

for (const [name, answer] of [["a server failure", reply(500, "XX000", "x")], ["a server timeout", reply(500, "57014", "canceling statement due to statement timeout")], ["a busy server", reply(409, "PT409", "REPORT_GENERATION_BUSY")]]) {
  test(`${name} on the quantities read leaves the exports usable and qualified, and Read again recovers`, { timeout: 60000 }, async () => {
    const app = await open({ failQuantities: answer }), p = app.page;
    await p.click('[data-act="run"]'); await shown(p); await ready(p);
    assert.match(await p.locator('[data-export="qualified"]').innerText(), /could not be read\. You can export; the export says so/);
    assert.match(await p.locator(".pr-lens .pr-doc").innerText(), /Indent coverage and quantities could not be read/);
    assert.doesNotMatch(await p.locator(".pr-lens .pr-doc").innerText(), /access restricted|do not have permission/i);
    app.mock.st.failQuantities = null; await p.click('[data-act="qty-retry"]');
    await p.waitForFunction(() => !document.querySelector("[data-export]")); await ready(p);
    assert.doesNotMatch(await p.locator(".pr-lens .pr-doc").innerText(), /could not be read/);
    assert.equal(calls(app, "doc"), 1, "the report is not read again"); assert.equal(calls(app, "qty"), 2);
    await app.close();
  });
}

test("regenerating while the quantities are pending, then failing, does not leave the exports disabled", { timeout: 60000 }, async () => {
  const app = await open({ quantityDelayMs: 2500 }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await p.waitForSelector('[data-export="preparing"]');
  app.mock.st.failDocument = { response: reply(409, "PT409", "REPORT_GENERATION_BUSY") };
  await p.click('[data-act="run"]');
  await p.waitForFunction(() => /report on screen is unchanged/.test(document.querySelector(".pr-lens")?.innerText || "")); await ready(p);
  await p.waitForTimeout(2600); // the cancelled read would have answered by now
  assert.equal(await p.locator('[data-export="qualified"]').count(), 1, "the late answer of the cancelled read is not used");
  await app.close();
});

test("changing the report while a read is pending discards it: no export of the earlier period", { timeout: 60000 }, async () => {
  const app = await open({ quantityDelayMs: 1200 }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p);
  await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
  await p.waitForTimeout(1500);
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0); assert.equal(await enabled(p, "pdf"), false);
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  assert.match(await p.locator(".pr-lens .pr-doc").innerText(), /Sales[\s\S]*November/);
  await app.close();
});

test("a reader without the material views gets no quantities read, no wait and an access statement", { timeout: 60000 }, async () => {
  const app = await open({ supply: null, withheld: ["material_shortages"] }), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  assert.equal(calls(app, "qty"), 0); assert.equal(await p.locator("[data-export]").count(), 0);
  assert.match(await p.locator(".pr-lens .pr-doc").innerText(), /outside the access used for this report/);
  await app.close();
});

const OTHER = "00000000-0000-4000-8000-0000000000bb";
test("switching account clears the held report at once and reads the new account's access", { timeout: 60000 }, async () => {
  const app = await open(), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  await p.evaluate((id) => { window.__userId = id; for (const f of window.__authListeners) f("SIGNED_IN", { user: { id } }); }, OTHER);
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0, "cleared in the same turn, before any read");
  await p.waitForTimeout(800); // the dashboard also re-reads the access and mounts the lens again for the new account
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0); assert.equal(await enabled(p, "pdf"), false);
  await p.click('[data-act="run"]'); await shown(p);
  // the same account's token refresh is not a switch
  await p.evaluate((id) => { for (const f of window.__authListeners) f("TOKEN_REFRESHED", { user: { id } }); }, OTHER);
  assert.equal(await p.locator(".pr-lens .pr-doc").count(), 1);
  await app.close();
});

test("an export is refused when the session belongs to another account, even if no event arrived", { timeout: 60000 }, async () => {
  const app = await open(), p = app.page;
  await p.click('[data-act="run"]'); await shown(p); await ready(p);
  let downloads = 0; p.on("download", () => downloads++);
  await p.evaluate((id) => { window.__userId = id; }, OTHER);
  await p.click('[data-act="pdf"]');
  await p.waitForFunction(() => /different account is now signed in/.test(document.querySelector(".pr-lens")?.innerText || ""));
  await p.waitForTimeout(500);
  assert.equal(downloads, 0); assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0);
  await app.close();
});

// ---- the account check at export fails closed
const held = async (kind, extra = {}) => {
  const app = await open(extra), p = app.page; app.files = 0; p.on("download", () => app.files++);
  if (kind) await p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="${kind}"]`).dispatchEvent("click");
  await p.click('[data-act="run"]'); await shown(p); await ready(p); return app;
};
const says = (p, re) => p.waitForFunction((x) => new RegExp(x).test(document.querySelector(".pr-lens")?.innerText || ""), re.source);
const noReport = async (app) => { await app.page.waitForTimeout(400); assert.equal(app.files, 0, "nothing exported"); assert.equal(await app.page.locator(".pr-lens .pr-doc").count(), 0, "report cleared"); assert.equal(await app.page.locator(".pr-dlg").count(), 0, "no dialog left"); };

for (const act of ["pdf", "share-image"]) {
  test(`${act}: no session refuses the export and clears the report`, { timeout: 60000 }, async () => {
    const app = await held(); await app.page.evaluate(() => { window.__noSession = true; });
    await app.page.click(`[data-act="${act}"]`); await app.page.waitForFunction(() => !document.querySelector(".pr-lens .pr-doc"));
    await noReport(app); await app.close();
  });
  for (const [name, set] of [["throws", () => { window.__sessionFails = "throw"; }], ["returns an error", () => { window.__sessionFails = "error"; }], ["names no account", () => { window.__noUserId = true; }]]) {
    test(`${act}: a session read that ${name} refuses the export`, { timeout: 60000 }, async () => {
      const app = await held(), p = app.page; await p.evaluate(set);
      await p.click(`[data-act="${act}"]`); await says(p, /Nothing was exported: your sign-in could not be confirmed/);
      await p.waitForTimeout(400); assert.equal(app.files, 0); assert.equal(await p.locator(".pr-dlg").count(), 0);
      await p.evaluate(() => { window.__sessionFails = null; window.__noUserId = false; }); await p.click('[data-act="pdf"]'); await p.waitForEvent("download"); // recovers once the session can be read
      await app.close();
    });
  }
}

test("a sign-out event clears the report and an open infographic", { timeout: 60000 }, async () => {
  const app = await held(), p = app.page; await p.click('[data-act="share-image"]'); await p.waitForSelector(".pr-dlg");
  await p.evaluate(() => { window.__noSession = true; for (const f of window.__authListeners) f("SIGNED_OUT", null); });
  await noReport(app); await app.close();
});

test("switching account while an export is being prepared: no file, no dialog, nothing of the earlier account", { timeout: 60000 }, async () => {
  for (const act of ["pdf", "share-image"]) for (const event of [true, false]) {
    const app = await held(), p = app.page;
    // the account changes after the first checks have passed: from the third session read on
    await p.evaluate(([id, event]) => { let n = 0; window.__sessionHook = async () => { if (++n < 3 || window.__userId === id) return; window.__userId = id; if (event) for (const f of window.__authListeners) f("SIGNED_IN", { user: { id } }); }; }, [OTHER, event]);
    await p.click(`[data-act="${act}"]`); await p.waitForFunction(() => !document.querySelector(".pr-lens .pr-doc")); await noReport(app); await app.close();
  }
});

test("a finished infographic is not saved for another account, and saves for its own", { timeout: 60000 }, async () => {
  const app = await held(), p = app.page; await p.click('[data-act="share-image"]'); await p.waitForSelector('.pr-dlg [data-act2="save"]');
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click('.pr-dlg [data-act2="save"]')]); assert.match(dl.suggestedFilename(), /infographic\.png$/);
  app.files = 0; await p.evaluate((id) => { window.__userId = id; }, OTHER); await p.click('.pr-dlg [data-act2="save"]');
  await p.waitForFunction(() => !document.querySelector(".pr-lens .pr-doc")); await noReport(app); await app.close();
});

test("rights that changed since the report was read clear it; rights that cannot be read refuse the export", { timeout: 60000 }, async () => {
  const answer = (app, fn) => app.page.route("**/rest/v1/rpc/ei_capabilities", fn);
  const changed = await held(), p = changed.page; let caps = null;
  await answer(changed, async (r) => { const x = await changed.mock.handle("ei_capabilities", {}); caps = JSON.parse(x.text); const off = (o) => { for (const k of Object.keys(o)) { if (o[k] && typeof o[k] === "object") off(o[k]); else if (o[k] === true) o[k] = false; } }; off(caps); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(caps) }); });
  await p.click('[data-act="pdf"]'); await p.waitForFunction(() => !document.querySelector(".pr-lens .pr-doc")); await noReport(changed); await changed.close();
  const failed = await held(); await answer(failed, (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"code":"XX000","message":"x"}' }));
  await failed.page.click('[data-act="pdf"]'); await says(failed.page, /Nothing was exported: your access could not be confirmed/); assert.equal(failed.files, 0); await failed.close();
});

test("a report answered after the account changed is never shown", { timeout: 60000 }, async () => {
  const app = await open(), p = app.page;
  await p.route("**/rest/v1/rpc/ei_periodic_report_document_v1", async (r) => { await p.evaluate((id) => { window.__userId = id; }, OTHER); await r.fallback(); });
  await p.click('[data-act="run"]'); await says(p, /different account is now signed in/);
  await p.waitForTimeout(400); assert.equal(await p.locator(".pr-lens .pr-doc").count(), 0); await app.close();
});

test("at phone width the export status fits and nothing scrolls sideways", { timeout: 60000 }, async () => {
  const app = await open({ failQuantities: reply(500, "XX000", "x") }, { contextOptions: { hasTouch: true } }), p = app.page; await p.setViewportSize({ width: 375, height: 812 });
  await p.click('[data-act="run"]'); await shown(p); await p.waitForSelector('[data-export="qualified"]');
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.equal(await p.locator('[data-act="qty-retry"]').isVisible(), true);
  await app.close();
});

test("choosing a month reports that month, not the one before it", { timeout: 60000 }, async () => {
  const app = await open(), p = app.page;
  await p.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
  await p.fill("#prDate", "2026-09"); await p.dispatchEvent("#prDate", "change");
  assert.equal(await p.locator(".pr-lens .pr-range").innerText(), "September 2026");
  await p.click('[data-act="run"]'); await shown(p);
  assert.equal(app.mock.st.calls.find((c) => c.name === "ei_periodic_report_document_v1").args.p_end, "2026-09-30");
  await app.close();
});
test("export buttons: one shared style on the Daily, Weekly and Monthly tabs, side by side with unbroken labels on wide screens, and no clipping on narrow ones", async () => {
  const app = await openApp(browser, base, { open: true, mockOptions: { final: true, ind: true } }), p = app.page, styles = new Set();
  const read = () => p.evaluate(() => { const box = (e) => e.getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, w: innerWidth, b: [...document.querySelectorAll('.pr-lens .pr-toolbar .pr-btn-export')].map((e) => { const s = getComputedStyle(e), i = e.querySelector("svg"), r = box(e), l = e.querySelector(".pr-bl"); return { act: e.dataset.act, y: r.y, x: r.x, right: r.right, h: r.height, label: getComputedStyle(l).display === "none" ? 0 : box(l).height / parseFloat(getComputedStyle(l).lineHeight === "normal" ? 18 : getComputedStyle(l).lineHeight), clip: e.scrollWidth > e.clientWidth, aria: e.getAttribute("aria-label"), style: [s.backgroundColor, s.borderColor, s.borderRadius, s.color, s.font, s.padding, box(i).width, getComputedStyle(i).backgroundColor].join("|") }; }) }; });
  for (const kind of ["daily", "weekly", "monthly"]) {
    await p.setViewportSize({ width: 1280, height: 900 });
    if (kind !== "daily") await p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="${kind}"]`).click();
    await p.click('.pr-lens [data-act="run"]'); await p.waitForSelector('.pr-lens [data-act="pdf"]:not([disabled])');
    for (const width of [1440, 1280, 1024, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 900 }); await p.waitForTimeout(200); const m = await read(), [a, b] = m.b, at = `${kind} ${width}`;
      assert.deepEqual(m.b.map((x) => x.act), ["share-image", "pdf"], at); assert.deepEqual(m.b.map((x) => x.aria), ["Share infographic", "Download PDF"]);
      assert.equal(a.y, b.y, `one row at ${at}`); assert.equal(a.h, b.h); assert.ok(a.right <= b.x && b.right <= m.w && a.x >= 0, `inside the page at ${at}`); assert.ok(m.over <= 0, `no sideways scroll at ${at}`); assert.ok(!a.clip && !b.clip, `not clipped at ${at}`);
      if (width >= 768) assert.ok([a, b].every((x) => x.label > 0 && x.label < 1.5), `labels on one line at ${at}`);
      if (width === 1280) { styles.add(a.style); styles.add(b.style); }
    }
  }
  assert.equal(styles.size, 1, "the same style for both buttons on all three tabs"); await app.close();
});
test("infographic: 'No sales data available' stays inside the Sales card for the daily, weekly and monthly reports", async () => {
  const app = await openApp(browser, base, { open: true, mockOptions: { final: true, ind: true } }), p = app.page;
  for (const [kind, end] of [["daily", "2026-12-14"], ["weekly", "2026-12-13"], ["monthly", "2026-11-30"]]) {
    const doc = JSON.parse((await app.mock.handle("ei_periodic_report_document_v1", { p_kind: kind, p_end: end })).text);
    Object.assign(doc.sections.sales.data.prior_year, { observed_mapped_amount: null, status: "UNAVAILABLE", source_watermark: null, unavailable_reason: "NO_TRANSACTIONS_RECORDED", availability: { state: "AVAILABLE_THROUGH_REQUEST", latest_mapped_date: "2026-12-14" } });
    const m = await p.evaluate(async ([doc, v]) => { const { briefingHtml } = await import(`./js/periodic-reporting-brief.js?v=${v}`), host = document.createElement("div"); host.className = "pr-cardhost"; host.style.cssText = "position:fixed;left:0;top:0;width:540px"; host.innerHTML = briefingHtml(doc, { exportedAt: new Date("2026-12-15T05:00:00Z") }); document.body.append(host); await document.fonts.ready;
      const card = host.querySelector(".mi-sales"), edge = card.getBoundingClientRect().right, at = [...card.querySelectorAll("*")].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; }); const out = { text: card.textContent, over: Math.max(...at) - edge }; host.remove(); return out; }, [doc, TOKEN_A]);
    assert.match(m.text, /No sales data available/, kind); assert.ok(m.over <= 0, `${kind}: text passes the card edge by ${m.over}px`);
  }
  await app.close();
});
