// Export preparation timing on synthetic data: node scripts/periodic-reporting/client/export-timing.mjs [runs] [cpuSlowdown]
// Server answers are simulated (document 300 ms, quantities 1000 ms by default), so only the client's own share is measured here.
import { startServer, launch, openApp } from "./harness.mjs";
const RUNS = Number(process.argv[2] || 5), CPU = Number(process.argv[3] || 4), DOC = 300, QTY = 1000;
const { server, base } = await startServer(), browser = await launch(), med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (const kind of ["daily", "weekly", "monthly"]) {
  const rows = [];
  for (let i = 0; i < RUNS; i++) {
    const app = await openApp(browser, base, { open: true, mockOptions: { final: true, ind: true, supply: {}, documentDelayMs: DOC, quantityDelayMs: QTY } }), p = app.page;
    if (kind !== "daily") await p.locator(`.pr-lens .xs-tabs [data-act="kind"][data-k="${kind}"]`).dispatchEvent("click");
    const cdp = await p.context().newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
    rows.push(await p.evaluate(() => new Promise((done) => {
      const t = {}, now = () => performance.now(), real = window.fetch, start = now();
      window.fetch = async (u, o) => {
        const b = String(o?.body || ""), k = String(u).includes("_document_v1") ? "doc" : b.includes("material_quantities") ? "qty" : null;
        if (k) t[`${k}Start`] = now(); const r = await real(u, o);
        if (k) { const text = r.text.bind(r); r.text = async () => { const x = await text(); t[`${k}End`] = now(); return x; }; } return r;
      };
      const tick = () => {
        const on = (a) => document.querySelector(`.pr-lens [data-act="${a}"]`)?.disabled === false;
        if (!t.shown && document.querySelector(".pr-lens .pr-doc")) t.shown = now();
        if (t.qtyEnd && !t.png && on("share-image")) t.png = now(); if (t.qtyEnd && !t.pdf && on("pdf")) t.pdf = now();
        if (t.png && t.pdf) { window.fetch = real; done(Object.fromEntries(Object.entries({ document: t.docEnd - t.docStart, shownAfterDocument: t.shown - t.docEnd, quantitiesSentAfterDocument: t.qtyStart - t.docEnd, quantities: t.qtyEnd - t.qtyStart, preparation: t.png - t.qtyEnd, infographicAfterDocument: t.png - t.docEnd, pdfAfterDocument: t.pdf - t.docEnd, total: t.pdf - start }).map(([k, v]) => [k, Math.round(v)]))); }
        else requestAnimationFrame(tick);
      };
      tick(); document.querySelector('.pr-lens [data-act="run"]').click();
    })));
    await app.close();
  }
  console.log(kind, JSON.stringify(Object.fromEntries(Object.keys(rows[0]).map((k) => [k, med(rows.map((r) => r[k]))]))));
}
await browser.close(); server.close();
