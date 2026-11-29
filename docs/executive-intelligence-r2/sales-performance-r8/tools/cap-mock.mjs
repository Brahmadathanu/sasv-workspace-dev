// Evidence helper (not a CI test). Fixture-only: drives the real client against the in-page Supabase stub, or renders the mockup page. Run from the repository root: node docs/executive-intelligence-r2/sales-performance-r8/tools/<script>.mjs <outDir>. cap-mock/measure need Playwright on NODE_PATH.
import fs from "node:fs"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const root=new URL("..", import.meta.url).pathname.replace(/\/$/, ""); const out=root+"/after"; fs.mkdirSync(out,{recursive:true});
const url=(v)=>`file://${root}/mockups/sales-proposal.html?v=${v}`;
const plan={summary:[1440,768,390,320],products:[1440,768,390,320],history:[1440,768,390,320],territory:[1440,768,390,320],"territory-drill":[1440,390],"territory-future":[1440,390],exceptions:[1440,390],health:[1440,390],filters:[1440,390],states:[1440,390],nav:[1440]};
const b=await chromium.launch(); const log=[];
for(const [v,ws] of Object.entries(plan)) for(const w of ws){ const c=await b.newContext({viewport:{width:w,height:900},deviceScaleFactor:1}); const p=await c.newPage(); await p.goto(url(v)); await p.waitForTimeout(250);
  const m=await p.evaluate(()=>({sw:document.documentElement.scrollWidth,vw:innerWidth})); log.push({v,w,...m,overflow:m.sw>m.vw});
  await p.screenshot({path:`${out}/${v}-${w}.png`,fullPage:true}); await c.close(); }
fs.writeFileSync(out+"/mock-metrics.json",JSON.stringify(log,null,1)); await b.close(); console.log(log.filter(l=>l.overflow));
