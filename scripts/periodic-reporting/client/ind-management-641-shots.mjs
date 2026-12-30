// Visual evidence of the periodic management reports on synthetic data: node scripts/periodic-reporting/client/ind-management-641-shots.mjs <out-dir>
// Writes the three infographics as exported, the screen at three widths and its reduced states, and the three PDFs.
import fs from "node:fs";
import { startServer, launch, openApp } from "./harness.mjs";
import { withSupply, withIndicators, INDICATOR_ROWS as rows } from "./fixtures.mjs";
import { buildReportPdf } from "../../../public/shared/js/periodic-reporting-report.js";
import { buildAnnexures } from "../../../public/shared/js/periodic-reporting-annex.js";
const out = process.argv[2] || ".", mock = { final: true, ind: true, unassigned: true, namedSku: "ranked" }, exportedAt = new Date("2026-12-25T14:27:00Z");
const { server, base } = await startServer(), browser = await launch();
const screens = [["screen-1280", 1280, {}], ["screen-768", 768, {}], ["screen-375", 375, {}], ["screen-restricted", 1280, { access: "denied" }], ["screen-unavailable", 1280, { state: "UNAVAILABLE" }], ["screen-old-server", 1280, {}, true]];
await Promise.all(screens.map(async ([name, width, supply, old]) => {
  const app = await openApp(browser, base, { open: true, mockOptions: { ...mock, supply: { rows, ...supply }, indicators: !old } });
  await app.page.setViewportSize({ width, height: width < 500 ? 3200 : 2200 });
  await app.page.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
  await app.page.click('[data-act="run"]');
  await app.page.waitForSelector(".mi-screen", { timeout: 40000 });
  await app.page.waitForTimeout(800);
  const m = await app.page.evaluate(() => ({ report: document.querySelector(".ps-screen").getBoundingClientRect().height, sideways: document.documentElement.scrollWidth - innerWidth }));
  console.log(name, JSON.stringify(m), app.errors.slice(0, 3).join(" | "));
  await app.page.locator(".ps-screen").screenshot({ path: `${out}/${name}.png` });
  await app.close();
}));
// the infographic at its export width (540 css px, exported at 2x), rendered by the client's own rasteriser from the on-page document
for (const kind of ["daily", "weekly", "monthly"]) {
  const app = await openApp(browser, base, { open: true, mockOptions: mock }), p = app.page;
  const end = kind === "daily" ? "2026-12-23" : kind === "weekly" ? "2026-12-20" : "2026-11-30";
  const raw = JSON.parse((await app.mock.handle("ei_periodic_report_document_v1", { p_kind: kind, p_end: end })).text);
  const doc = withIndicators(withSupply(raw.doc || raw, { rows }));
  const r = await p.evaluate(async (doc) => {
    const { briefingHtml } = await import("./js/periodic-reporting-brief.js?v=20261230-pr39");
    const { rasterize } = await import("./js/periodic-reporting-export.js?v=20261230-pr39");
    const im = await rasterize(briefingHtml(doc, { exportedAt: new Date("2026-12-25T14:27:00Z") }), { width: 540, scale: 2, cls: "pr-cardhost" });
    const blob = im.blob || im, url = await new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(blob); });
    return { url, width: im.width, height: im.height };
  }, doc);
  fs.writeFileSync(`${out}/ig-${kind}.png`, Buffer.from(r.url.split(",")[1], "base64"));
  const pdf = buildReportPdf({ doc, annexures: buildAnnexures(doc), exportedAt });
  fs.writeFileSync(`${out}/report-${kind}.pdf`, pdf);
  console.log(kind, "infographic", r.width, r.height, "pdf", JSON.stringify(pdf.meta));
  await app.close();
}
await browser.close(); server.close();
