// Evidence helper (not a CI test). Fixture-only: drives the real client against the in-page Supabase stub, or renders the mockup page. Run from the repository root: node docs/executive-intelligence-r2/sales-performance-r8/tools/<script>.mjs <outDir>. cap-mock/measure need Playwright on NODE_PATH.
import { createRequire } from "node:module"; const require=createRequire(import.meta.url); const {chromium}=require("playwright");
const b=await chromium.launch(); const out={};
for (const [v,sel] of [["summary",".pos"],["history",".chart"],["territory",".sec"]]) for (const w of [390,320]) { const c=await b.newContext({viewport:{width:w,height:800}}); const p=await c.newPage(); await p.goto(`file://${new URL('../mockups/sales-proposal.html', import.meta.url).pathname}?v=${v}`); await p.waitForTimeout(200);
 out[v+"-"+w]=await p.evaluate((s)=>Math.round(document.querySelector(s).getBoundingClientRect().top - document.querySelector('.frame').getBoundingClientRect().top),sel); await c.close(); }
console.log(JSON.stringify(out)); await b.close();
