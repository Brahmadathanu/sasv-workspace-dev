// Final-client visual evidence (synthetic mock server; the November statement is the deterministic fixture). Run: node scripts/periodic-reporting/client/capture-final.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { startServer, launch, openApp } from "./harness.mjs";
import { novemberData } from "./november-benchmark.mjs";

const out = path.resolve(process.argv[2] || "evidence");
fs.mkdirSync(out, { recursive: true });
const { server, base } = await startServer();
const browser = await launch();
const sizes = { desktop: [1280, 900], tablet: [768, 1024], mobile: [390, 844], narrow: [320, 640] };
const shot = async (p, name, full = true) => { await p.waitForTimeout(350); await p.screenshot({ path: path.join(out, name + ".png"), fullPage: full }); console.log("wrote", name); };
const wire = (v) => JSON.stringify(v).replace(/\{"__t":"([^"]+)"\}/g, "$1");
const novText = () => {
  const d = novemberData();
  d.rows.forEach((r, i) => { if (i % 29 === 3) r.product_name = "Ashtavargam Kashayam Extra Strength Classical Preparation for Long-Term Seasonal Use (Special Export Pack)"; });
  return wire({ contract_version: 1, report_id: "sasv:wip:2026-11-30", kind: "wip", to: "2026-11-30", generation_state: "ON_DEMAND", sections: { wip: { section: "wip", report_id: "sasv:wip:2026-11-30", status: "AVAILABLE", data: d } } });
};
const tab = (p, k) => p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="${k}"]`).dispatchEvent("click");
const done = (p) => p.waitForSelector(".pr-lens .pr-doc, .pr-lens .pw-doc", { timeout: 60000 });
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const report = [];
try {
  for (const [label, [width, height]] of Object.entries(sizes)) {
    const opts = { open: true, contextOptions: { hasTouch: width < 800 } };
    for (const kind of ["daily", "weekly", "monthly"]) {
      const app = await openApp(browser, base, { ...opts, mockOptions: { final: true, activity: "ESTABLISHED_ZERO" } });
      await app.page.setViewportSize({ width, height });
      await tab(app.page, kind); await app.page.click('[data-act="run"]'); await done(app.page);
      await shot(app.page, `${kind}-${label}`);
      report.push([`${kind}-${label}`, await overflow(app.page)]);
      await app.close();
    }
    // statement: stage controls, inline WIP partial fixture, then the November benchmark with long names (multipage on export)
    let app = await openApp(browser, base, { ...opts, mockOptions: { wipState: "dept-wippartial" } });
    let p = app.page; await p.setViewportSize({ width, height });
    await tab(p, "wip"); await p.waitForSelector(".pr-lens .pr-stage-set");
    await shot(p, `statement-stage-controls-${label}`, false);
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
    await shot(p, `statement-inline-wip-${label}`);
    report.push([`statement-inline-${label}`, await overflow(p)]);
    await app.close();
    app = await openApp(browser, base, { ...opts, mockOptions: { wipState: "dept" } });
    p = app.page; await p.setViewportSize({ width, height });
    app.mock.st.failDocument = { response: { status: 200, text: novText() } };
    await tab(p, "wip"); await p.waitForSelector(".pr-lens .pr-stage-set"); await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
    await shot(p, `statement-november-${label}`);
    report.push([`statement-november-${label}`, await overflow(p)]);
    await app.close();
    // states: loading, busy (with a previously valid report kept), permission, network
    app = await openApp(browser, base, { ...opts, mockOptions: { documentDelayMs: 4000 } });
    p = app.page; await p.setViewportSize({ width, height });
    await tab(p, "monthly"); await p.click('[data-act="run"]'); await p.waitForTimeout(700); await shot(p, `state-loading-${label}`, false);
    await done(p);
    app.mock.st.documentDelayMs = 0; app.mock.st.failDocument = { response: { status: 409, text: JSON.stringify({ code: "PT409", message: "REPORT_GENERATION_BUSY" }) } };
    await p.click('.pr-lens [data-act="run"]'); await p.waitForTimeout(1200); await shot(p, `state-busy-keeps-report-${label}`, false);
    app.mock.st.failDocument = { response: { status: 403, text: JSON.stringify({ code: "42501", message: "denied" }) } };
    await p.click('.pr-lens [data-act="run"]').catch(() => {}); await p.waitForTimeout(1200); await shot(p, `state-permission-${label}`, false);
    await app.close();
    app = await openApp(browser, base, { ...opts });
    p = app.page; await p.setViewportSize({ width, height });
    app.mock.st.failDocument = { response: { status: 409, text: JSON.stringify({ code: "PT409", message: "REPORT_GENERATION_BUSY" }) } };
    await p.click('[data-act="run"]'); await p.waitForTimeout(1200); await shot(p, `state-busy-first-${label}`, false);
    await app.close();
  }
  fs.writeFileSync(path.join(out, "overflow.json"), JSON.stringify(report, null, 1));
  console.log("horizontal overflow (px) per view:", JSON.stringify(report.filter((r) => r[1] !== 0)));
} finally { await browser.close(); server.close(); }
