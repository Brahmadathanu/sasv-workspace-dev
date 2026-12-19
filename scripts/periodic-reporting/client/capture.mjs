// Visual acceptance capture (synthetic mock server only). Run: node scripts/periodic-reporting/client/capture.mjs <outDir>
import fs from "node:fs";
import path from "node:path";
import { startServer, launch, openApp } from "./harness.mjs";

const out = path.resolve(process.argv[2] || "evidence");
fs.mkdirSync(out, { recursive: true });
const { server, base } = await startServer();
const browser = await launch();
const sizes = { desktop: { width: 1280, height: 900 }, mobile: { width: 390, height: 844 } };
const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: path.join(out, name + ".png"), fullPage: true }); console.log("wrote", name); };
async function generate(p, kind) {
  await p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="${kind}"]`).dispatchEvent("click");
  await p.click('[data-act="run"]');
  await p.waitForSelector(".pr-lens .pr-doc, .pr-lens .pw-doc, .pr-dlg", { timeout: 60000 });
}
try {
  for (const [label, viewport] of Object.entries(sizes)) {
    // weekly report with independent evidence and queue allocation flags
    let app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: label === "mobile" }, mockOptions: { evidence: "ok", queue: "ok", contract: "new" } });
    await app.page.setViewportSize(viewport);
    await generate(app.page, "weekly");
    await app.page.waitForSelector(".pr-lens .pr-gen", { state: "detached", timeout: 60000 }).catch(() => {});
    await shot(app.page, `weekly-${label}`);
    await app.close();
    // manufacturing statement (departmental): stage selection in the toolbar, all three stages, then two stages, then a statement with a line that has no rate
    app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: label === "mobile" }, mockOptions: { wipState: "dept" } });
    const p = app.page; await p.setViewportSize(viewport);
    await p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]`).dispatchEvent("click");
    await p.waitForSelector(".pr-lens .pr-stage-set");
    await shot(p, `statement-idle-${label}`);
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
    await shot(p, `statement-all-stages-${label}`);
    await p.setChecked('.pr-lens input[name="stage"][value="FG_BULK"]', false);
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-lens .pw-doc");
    await shot(p, `statement-two-stages-${label}`);
    await app.close();
    app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: label === "mobile" }, mockOptions: { wipState: "dept-partial" } });
    await app.page.setViewportSize(viewport);
    await app.page.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]`).dispatchEvent("click");
    await app.page.click('[data-act="run"]'); await app.page.waitForSelector(".pr-lens .pw-doc");
    await shot(app.page, `statement-no-rate-${label}`);
    await app.close();
    app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: label === "mobile" }, mockOptions: { wipState: "dept-wipest" } });
    await app.page.setViewportSize(viewport);
    await app.page.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]`).dispatchEvent("click");
    await app.page.click('[data-act="run"]'); await app.page.waitForSelector(".pr-lens .pw-doc");
    await shot(app.page, `statement-wip-estimate-${label}`);
    await app.close();
    app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: label === "mobile" }, mockOptions: { wipState: "none" } });
    await app.page.setViewportSize(viewport);
    await app.page.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]`).dispatchEvent("click");
    await app.page.click('[data-act="run"]');
    await app.page.waitForSelector(".pr-lens .pw-gate");
    await shot(app.page, `statement-refusal-${label}`);
    await app.close();
  }
} finally { await browser.close(); server.close(); }
