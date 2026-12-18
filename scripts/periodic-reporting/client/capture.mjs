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
    // manufacturing statement: stage dialog, qualified statement (two stages), trial, refusal
    app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: label === "mobile" }, mockOptions: { wipState: "bank" } });
    const p = app.page; await p.setViewportSize(viewport);
    await p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]`).dispatchEvent("click");
    await p.click('[data-act="run"]'); await p.waitForSelector(".pr-dlg .pr-stage-set");
    await shot(p, `statement-stage-dialog-${label}`);
    await p.setChecked('.pr-dlg input[value="FG_BULK"]', false);
    await p.click('.pr-dlg [data-act="stage-go"]'); await p.waitForSelector(".pr-lens .pw-doc");
    await shot(p, `statement-official-${label}`);
    await p.click('[data-act="trial"]'); await p.waitForSelector(".pr-dlg"); await p.click('.pr-dlg [data-act="stage-go"]');
    await p.waitForSelector(".pr-lens .pw-doc[data-trial]");
    await shot(p, `statement-trial-${label}`);
    await app.close();
    app = await openApp(browser, base, { open: true, contextOptions: { hasTouch: label === "mobile" }, mockOptions: { wipState: "none" } });
    await app.page.setViewportSize(viewport);
    await app.page.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="wip"]`).dispatchEvent("click");
    await app.page.click('[data-act="run"]'); await app.page.waitForSelector(".pr-dlg"); await app.page.click('.pr-dlg [data-act="stage-go"]');
    await app.page.waitForSelector(".pr-lens .pw-gate");
    await shot(app.page, `statement-refusal-${label}`);
    await app.close();
  }
} finally { await browser.close(); server.close(); }
