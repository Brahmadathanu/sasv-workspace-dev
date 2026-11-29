// Evidence helper (not a CI test). Fixture-only: drives the real client against the in-page Supabase stub, or renders the mockup page. Run from the repository root: node docs/executive-intelligence-r2/sales-performance-r8/tools/<script>.mjs <outDir>. cap-mock/measure need Playwright on NODE_PATH.
import fs from "node:fs";
import { launchBrowser, openDashboard, startServer, setHandler } from "../../../../scripts/mis-c1/mis-harness.mjs";
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const chromium = launchBrowser(); const srv = await startServer(); const browser = await chromium.launch();
const settle = async (p)=>{ await p.waitForFunction(()=>!document.querySelector("#salesView .table-loading-spinner, #salesView .ei-state[role=status]:not(.ei-state-unavailable)"),{timeout:8000}).catch(()=>{}); await p.waitForTimeout(500); };
const view = (v) => async (page) => { await page.click(`[data-sales-view="${v}"]`).catch(async()=>{}); await settle(page); };
const monthsH = (page) => setHandler(page, "ei_sales_history", (a) => { const mk=(m,v)=>({dimension_id:"ALL",dimension_name:"All sales",month:m,sales_value:v,source_reported_amount:v,actual_packages:100000,billed_packages:93000,asp_actual_package:100,asp_billed_package:107,coverage:v===null?"MISSING_OR_AMBIGUOUS_MEASURES":"OBSERVED_NOT_CERTIFIED"}); const vals=[9.1e6,10.2e6,9.8e6,11.4e6,12.9e6,null,13.7e6,12.1e6,11.8e6,13.3e6,13.26e6,11.3e6]; const rows=vals.map((v,i)=>mk(`${i<1?2025:2026}-${String(((i+11)%12)+1).padStart(2,"0")}-01`,v)); return {anchor:"2026-11-24",start_date:"2025-12-01",latest_mapped_date:"2026-11-24",total:12,limit:50,offset:0,quantity_basis:"NET_PACKAGE_COUNTS_NOT_PHYSICAL_QUANTITY",import_completeness:"NOT_CERTIFIED",rows}; });
const shots = [
 ["01-overview", async()=>{}],
 ["02-mtd", view("mtd")],
 ["03-history-month", async (p)=>{ await monthsH(p); await view("history")(p); }],
 ["04-history-product", async (p)=>{ await view("history")(p); await p.selectOption("#salesHistGroup","product"); await settle(p); }],
 ["05-exceptions", view("exceptions")],
 ["06-facility", view("facility")],
 ["07-coverage", view("coverage")],
];
const widths=[1440,768,390,320]; const log=[];
for (const [name, prep] of shots) for (const w of widths) {
  const { page, context } = await openDashboard(browser, srv.base, { width: w, height: w<600?800:900, lens: "sales", noWait: true });
  try {
    await page.waitForSelector("[data-sales-view]",{timeout:8000}); await settle(page);
    await prep(page);
    const m = await page.evaluate(()=>{ const de=document.documentElement; const sub=document.querySelector(".ei-subnav");
      const over=[...document.querySelectorAll(".ei-lens *")].filter(e=>{const r=e.getBoundingClientRect(); return r.width>0 && r.right>innerWidth+1 && !e.closest(".ei-table-wrap,.ei-subnav")}).slice(0,4).map(e=>(e.className&&e.className.baseVal===undefined?e.className:e.tagName)+":"+Math.round(e.getBoundingClientRect().right));
      const sc=[...document.querySelectorAll("*")].filter(e=>{const s=getComputedStyle(e);return (s.overflowY==="auto"||s.overflowY==="scroll")&&e.scrollHeight>e.clientHeight+2}).map(e=>e.id||e.className.toString().slice(0,30));
      return {vw:innerWidth, docScrollW:de.scrollWidth, subnavH: Math.round(sub?.getBoundingClientRect().height||0), subnavOverflowPx: sub? sub.scrollWidth-sub.clientWidth:0, vScrollers:sc, overflowRight:over}; });
    log.push({name,w,...m});
    await page.screenshot({ path: `${out}/${name}-${w}.png` });
  } catch(e){ log.push({name,w,error:String(e).slice(0,140)}); }
  await context.close();
}
// narrow filter sheet
for (const w of [390]) { const { page, context } = await openDashboard(browser, srv.base, { width: w, height: 800, lens: "sales", noWait: true });
  await page.waitForSelector("[data-sales-view]"); await settle(page); await page.click("#salesFilterToggle"); await page.waitForTimeout(400); await page.screenshot({path:`${out}/08-filters-${w}.png`}); await context.close(); }
fs.writeFileSync(out+"/metrics.json", JSON.stringify(log,null,1));
await browser.close(); srv.server.close(); console.log("done");
