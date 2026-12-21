// Exercise the real PEQ renderTable implementation, including the raw-material tooltip branches.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as G from "../../../public/shared/js/peq-gate-state.js";
const src=fs.readFileSync(new URL("../../../public/shared/js/production-execution-queue.js", import.meta.url),"utf8");
const start=src.indexOf("function renderTable(rows) {"), end=src.indexOf("\nfunction openDetails(row)",start);
assert.ok(start>=0 && end>start);
const elem=()=>({children:[], appendChild(x){this.children.push(x)}, addEventListener(){}, set innerHTML(v){this.children=[]}, get innerHTML(){return ""}});
function render(rows){
  const tableBody=elem();
  const ctx=vm.createContext({tableBody,document:{createElement:elem,getElementById:()=>null},console:{debug(){}},setStatus(){},clearStatus(){},renderSummaryStrip(){},CURRENT_ROWS:[],PAGE_SIZE:25,CURRENT_PAGE:1,LAST_PAGE_ROWS:[],openDetails(){},laneClass:G.laneClass,pmDisplay:G.pmDisplay,getRmDisplay:G.rmDisplay,EVIDENCE_REVIEW_HINT:G.EVIDENCE_REVIEW_HINT,formatBatchSize:()=>"-",formatStorageQty:()=>"-",shouldShowIssueBadge:()=>false});
  vm.runInContext(src.slice(start,end),ctx);
  ctx.renderTable(rows);
  return tableBody.children;
}
const make=(state,stage="WIP")=>G.applyEvidenceContract({product_id:1,product_name:"Fixture",batch_number:"A",primary_state:stage,priority_rank_v4:1,evidence_contract:"GATE_EVIDENCE_V1",rm_evidence_state:state,pm_evidence_state:"CLEAR",evidence_lane:state==="BLOCKED"||state==="REVIEW"?3:1});
test("actual PEQ renderer handles all RM statuses and renders every row",()=>{
 const rows=[make("CLEAR"),make("NA","FG_BULK"),make("BLOCKED"),make("RECEIVING"),make("REVIEW")];
 const rendered=render(rows);
 assert.equal(rendered.length,rows.length);
 const chips=rendered.map(r=>r.children[8].children[0]);
 assert.deepEqual(chips.map(x=>x.textContent),["RM OK","N/A","RM Blocked","RM Receiving","Evidence review"]);
 assert.match(chips[2].title,/Blocked after priority/);
 assert.match(chips[3].title,/Receiving-backed/);
 assert.equal(chips[4].title,G.EVIDENCE_REVIEW_HINT);
});
