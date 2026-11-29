// Evidence helper (not a CI test). Fixture-only: drives the real client against the in-page Supabase stub, or renders the mockup page. Run from the repository root: node docs/executive-intelligence-r2/sales-performance-r8/tools/<script>.mjs <outDir>. cap-mock/measure need Playwright on NODE_PATH.
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, setHandler } from "../../../../scripts/mis-c1/mis-harness.mjs";
const out = process.argv[2];
const chromium = launchBrowser(); const srv = await startServer(); const browser = await chromium.launch();
const log=[];
for (const w of [1440,768,390,320]) {
  const { page, context } = await openDashboard(browser, srv.base, { width: w, height: w<600?800:900, lens: "sales", noWait: true });
  await page.waitForSelector("[data-sales-view]",{timeout:8000}); await page.waitForTimeout(800);
  await setHandler(page, "ei_sales_history", (a) => { const vals=[9.1e6,10.2e6,9.8e6,11.4e6,12.9e6,null,13.7e6,12.1e6,11.8e6,13.3e6,13.26e6,11.3e6]; const rows=vals.map((v,i)=>({dimension_id:"ALL",dimension_name:"All sales",month:`${i<1?2025:2026}-${String(((i+11)%12)+1).padStart(2,"0")}-01`,sales_value:v,source_reported_amount:v===null?9.0e6:v,actual_packages:100000,billed_packages:93000,asp_actual_package:v?v/100000:null,asp_billed_package:v?v/93000:null,coverage:v===null?"MISSING_OR_AMBIGUOUS_MEASURES":"OBSERVED_NOT_CERTIFIED",ambiguous_amount_groups:v===null?2:0})); return {data:{anchor:"2026-11-24",start_date:"2025-12-01",latest_mapped_date:"2026-11-24",total:12,limit:50,offset:0,quantity_basis:"NET_PACKAGE_COUNTS_NOT_PHYSICAL_QUANTITY",import_completeness:"NOT_CERTIFIED",rows},error:null}; });
  await page.click('[data-sales-view="history"]'); await page.waitForSelector("#salesHistResults .ei-line-plot",{timeout:8000}).catch(()=>{}); await page.waitForTimeout(500);
  const m = await page.evaluate(()=>{ const svg=document.querySelector(".ei-line-plot"); const fig=document.querySelector(".ei-trend"); const host=document.querySelector("#tabPanel"); if(!svg) return {noChart:true};
    const hr=host.getBoundingClientRect(); const sr=svg.getBoundingClientRect();
    const pts=[...svg.querySelectorAll("circle,text")].map(e=>e.getBoundingClientRect()); const minL=Math.min(...pts.map(r=>r.left)), maxR=Math.max(...pts.map(r=>r.right));
    const stats=[...document.querySelectorAll(".ei-trend-stats li")].map(l=>{const r=l.getBoundingClientRect(); return [Math.round(r.left),Math.round(r.right)]});
    const labels=[...document.querySelectorAll(".ei-col-label")].map(l=>{const r=l.getBoundingClientRect(); return Math.round(r.width)});
    return {svgLeft:Math.round(sr.left),svgRight:Math.round(sr.right),svgW:Math.round(sr.width),svgH:Math.round(sr.height),pointMinLeft:Math.round(minL),pointMaxRight:Math.round(maxR),panelRight:Math.round(hr.right),figRight:Math.round(fig.getBoundingClientRect().right),statsX:stats,labelW:labels.slice(0,3)}; });
  log.push({w,...m}); await page.screenshot({ path: `${out}/03-history-month-${w}.png` }); await context.close(); }
fs.writeFileSync(out+"/metrics-history-chart.json", JSON.stringify(log,null,1));
await browser.close(); srv.server.close(); console.log("done");
