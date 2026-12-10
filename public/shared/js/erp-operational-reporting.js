import { supabase } from "./supabaseClient.js";
const status=document.getElementById("status"), tabs=document.getElementById("tabs"), panel=document.getElementById("panel");
const escapeValue=v=>String(v??"—").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const displays=[
 {id:"production",title:"Production Performance",summary:"Recorded BMR lifecycle distribution and monthly shop-floor log activity. These are entry counts—not manufactured product quantities or formal productivity KPIs.",tables:[["BMR lifecycle","production_batch_states",["state","batch_records"]],["Work logs by month","production_work_months",["work_month","work_log_entries","distinct_item_batch_references"]]]},
 {id:"materials",title:"Materials Inventory",summary:"Material master classification and coverage only. No per-item rates, stock valuations or supplier names.",tables:[["Material classes","materials_classification",["material_category","category_label","classified_stock_items"]],["Classification health","materials_classification_health",["check","records"]]]},
 {id:"finished",title:"Finished Goods",summary:"Distinct recorded FG bulk stock positions and packed SKU stock positions. This view does not aggregate dissimilar units or calculate rupee values.",tables:[["FG bulk positions by category","finished_bulk_categories",["category","nonzero_batch_stock_positions","distinct_products"]],["Pack stock reference","finished_pack_summary",["measure","count"]]]},
 {id:"stock",title:"Stock Checker Reference",summary:"Source coverage by godown, using SKU snapshot counts and source dates. It is not an actual stock valuation or a full SKU-by-SKU stock inquiry.",tables:[["SKU stock snapshot coverage","sku_stock_godowns",["godown_id","skus_in_snapshot","stock_snapshot_rows","latest_source_date"]]]},
 {id:"wip",title:"WIP & Work Logs",summary:"Aggregated existing operational status values. Individual operators, batch formulas, detailed work-log remarks and receipts are withheld.",tables:[["Recorded work-log statuses","work_in_progress",["recorded_status","work_log_entries"]]]},
 {id:"quality",title:"Quality & LIMS",summary:"Laboratory register and governance counts. These are not test outcomes, a COA or Quality release decisions.",tables:[["Analysis subjects","quality_analysis_subjects",["subject_type","registered_analyses"]],["Analysis workflow states","quality_analysis_states",["analysis_status","registered_analyses"]],["Quality governed records","quality_governance",["area","records"]]]},
 {id:"alerts",title:"Exception Monitoring",summary:"Illustrative data-quality signals only, not the official Executive Intelligence Management Alerts or a regulatory nonconformance determination.",tables:[["Example review signals","illustrative_exception_signals",["signal","count"]]]}
];
let data;
function drawTable(name,key,columns){
 const rows=Array.isArray(data?.[key])?data[key]:[];
 return '<h3>'+escapeValue(name)+' ('+rows.length+' groups)</h3>'+
 (!rows.length?'<p>No records available.</p>':
 '<div class="tablewrap"><table><thead><tr>'+columns.map(c=>'<th>'+escapeValue(c.replace(/_/g," "))+'</th>').join("")+'</tr></thead><tbody>'+
 rows.map(row=>'<tr>'+columns.map(c=>'<td>'+escapeValue(row[c])+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>');
}
function selectTab(tab){
 tabs.querySelectorAll("button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.tab===tab.id)));
 panel.innerHTML='<h2>'+escapeValue(tab.title)+'</h2><p>'+escapeValue(tab.summary)+'</p><aside>'+escapeValue(data.disclosure)+'</aside>'+
 tab.tables.map(t=>drawTable(...t)).join("");
}
async function init(){
 try{
  const {data:auth,error:authErr}=await supabase.auth.getSession();
  if(authErr||!auth.session?.user)throw Error("Sign in to the SASV PWA first.");
  const {data:ok,error:permErr}=await supabase.rpc("app_has_permission",{p_target:"module:erp-operational-reporting",p_mode:"view"});
  if(permErr||ok!==true)throw Error("This reporting viewer is not authorised for this account.");
  const {data:result,error}=await supabase.rpc("erp_external_operational_reporting");
  if(error)throw Error(error.message||"The reporting snapshot could not be retrieved.");
  data=result;
  status.textContent="Approved aggregate reference • Read-only • Generated "+escapeValue(data.generated_on);
  tabs.hidden=false;panel.hidden=false;
  tabs.innerHTML=displays.map(v=>'<button type="button" data-tab="'+escapeValue(v.id)+'" aria-selected="false">'+escapeValue(v.title)+'</button>').join("");
  tabs.addEventListener("click",event=>{const tab=event.target.closest("button[data-tab]");if(tab){const v=displays.find(x=>x.id===tab.dataset.tab);if(v)selectTab(v);}});
  selectTab(displays[0]);
 }catch(err){status.textContent="Access unavailable: "+(err.message||String(err));}
}
init();