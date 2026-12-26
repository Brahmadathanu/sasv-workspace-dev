// Visual evidence for issue #641 on synthetic data: node scripts/periodic-reporting/client/ind-management-641-shots.mjs <out-dir>
import fs from "node:fs";
import { startServer, launch, openApp } from "./harness.mjs";
import { withSupply } from "./fixtures.mjs";
const out = process.argv[2] || ".";
const { server, base } = await startServer(), browser = await launch();
for (const [name, width, supply] of [["screen-1280", 1280, {}], ["screen-768", 768, {}], ["screen-375", 375, {}], ["screen-restricted", 1280, { access: "denied" }], ["screen-unavailable", 1280, { state: "UNAVAILABLE" }]]) {
  const app = await openApp(browser, base, { open: true, mockOptions: { final: true, ind: true, unassigned: true, namedSku: "ranked", supply } });
  await app.page.setViewportSize({ width, height: width < 500 ? 3200 : 2200 });
  await app.page.locator('.pr-lens .xs-tabs [data-act="kind"][data-k="monthly"]').dispatchEvent("click");
  await app.page.click('[data-act="run"]');
  await app.page.waitForSelector(".mg-band", { timeout: 20000 }).catch(async () => console.log(name, "no band", (await app.page.innerText(".pr-lens")).slice(0, 400)));
  await app.page.waitForTimeout(800);
  const m = await app.page.evaluate(() => { const a = document.querySelector(".ps-screen"), c = document.querySelector(".mg-mat"); return { report: a?.getBoundingClientRect().height, materials: c?.getBoundingClientRect().height, sideways: document.documentElement.scrollWidth - window.innerWidth }; });
  console.log(name, JSON.stringify(m), app.errors.slice(0, 3).join(" | "));
  await app.page.locator(".ps-screen").screenshot({ path: `${out}/${name}.png` }).catch(() => app.page.screenshot({ path: `${out}/${name}.png`, fullPage: true }));
  await app.close();
}
// the infographic at its export width (540 css px, exported at 2x), rendered by the client's own rasteriser from the on-page document
for (const kind of ["daily", "weekly", "monthly"]) {
  const app = await openApp(browser, base, { open: true, mockOptions: { final: true, ind: true, unassigned: true, namedSku: "ranked" } }), p = app.page;
  const end = kind === "daily" ? "2026-12-23" : kind === "weekly" ? "2026-12-20" : "2026-11-30";
  const raw = JSON.parse((await app.mock.handle("ei_periodic_report_document_v1", { p_kind: kind, p_end: end })).text);
  const doc = withSupply(raw.doc || raw, {});
  const r = await p.evaluate(async (doc) => {
    const { briefingHtml } = await import("./js/periodic-reporting-brief.js?v=20261226-pr36");
    const { rasterize } = await import("./js/periodic-reporting-export.js?v=20261226-pr36");
    const im = await rasterize(briefingHtml(doc, { exportedAt: new Date("2026-12-25T14:27:00Z") }), { width: 540, scale: 2, cls: "pr-cardhost" });
    const blob = im.blob || im, url = await new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(blob); });
    return { url, width: im.width, height: im.height };
  }, doc);
  fs.writeFileSync(`${out}/ig-${kind}.png`, Buffer.from(r.url.split(",")[1], "base64"));
  console.log("screen-ig", kind, r.width, r.height);
  await app.close();
}
await browser.close(); server.close();
