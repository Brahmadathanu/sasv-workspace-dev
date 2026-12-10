import { supabase } from "./supabaseClient.js";
const status = document.getElementById("status"), tabs=document.getElementById("tabs"),panel=document.getElementById("panel");
const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const sections=[
 {id:"classification",title:"Product Identity",desc:"Separate manufacturing Product from commercial SKU. Existing classification levels are Category → Sub-category → Group → Sub-group → Product.",blocks:[["Product master — representative records","product_master",["product_name","base_uom","status","is_seasonal","is_llt"]]]},
 {id:"materials",title:"Materials & Utilities",desc:"Material classification is a distinct hierarchy. Indirect Materials & Utilities must not be collapsed into an arbitrary generic Consumables group.",blocks:[["Inventory categories","material_categories",["code","label"]],["Sub-categories","material_subcategories",["code","label","category_id"]],["Material groups","material_groups",["code","label","subcategory_id"]],["Material sub-groups","material_subgroups",["code","label","group_id"]]]},
 {id:"plant",title:"Physical Production Structure",desc:"Sections, subsections, areas and equipment are separate physical master concepts. These are not interchangeable with Cost Centres or Work Centres.",blocks:[["Sections","production_sections",["id","section_name"]],["Subsections","production_subsections",["section_id","subsection_name"]],["Areas","production_areas",["section_id","subsection_id","area_name"]],["Plant and machinery","equipment",["plant_name","area_id","status"]]]},
 {id:"routes",title:"Production Routes",desc:"Family → versioned family route → sequenced steps → product route and permitted overrides. Each route step has controlled repeat, skip, cycle and behaviour characteristics.",blocks:[["Route families","route_families",["family_code","family_name","status"]],["Family routes","family_routes",["route_family_id","route_name","route_version","status"]],["Illustrative route steps","route_steps",["family_route_id","sequence_no","step_key","behaviour_code","is_mandatory","allows_repeat","allows_skip_with_approval"]],["Product override operation types","route_override_types",["operation_type","entries"]]]},
 {id:"bmr",title:"Batch & BMR",desc:"One physical manufacturing Batch has one governed BMR identity and continues across its process steps. Lifecycle and execution states must not be confused.",blocks:[["Current BMR lifecycle overview","bmr_lifecycle",["lifecycle_status","batches"]]]},
 {id:"bom",title:"BOM Governance",desc:"Separate RM BOM, stock-item-owned SP BOM and Packing Template → SKU overrides → effective PM BOM. This view intentionally excludes ingredients and formula quantities.",blocks:[["High-level BOM record structure","bom_governance",["area","records"]]]},
 {id:"quality",title:"Quality & LIMS",desc:"A formal LIMS Analysis, its Protocol, Method, Specification, observations and approvals are not equivalent to a simple shop-floor Quality Check. The following are reference master identities, not actual analysis results.",blocks:[["Laboratory protocol types","quality_protocols",["category_code","category_name","subject_type","is_active"]],["Specification versions","quality_specifications",["spec_name","subject_type","version_no","is_active","effective_from","effective_to"]]]}
];
let snapshot=null;
const yesno=v=>typeof v==="boolean"?(v?"Yes":"No"):v??"—";
function table(title,key,cols){const rows=Array.isArray(snapshot?.[key])?snapshot[key]:[];return '<h3>'+esc(title)+' <small>('+rows.length+' shown)</small></h3>'+(!rows.length?'<p>No available records.</p>':'<div class="tablewrap"><table><thead><tr>'+cols.map(c=>'<th>'+esc(c.replace(/_/g," "))+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+cols.map(c=>'<td>'+esc(yesno(r?.[c]))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');}
function show(s){tabs.querySelectorAll("button").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.id===s.id)));panel.innerHTML='<h2>'+esc(s.title)+'</h2><p>'+esc(s.desc)+'</p><div class="note">Restricted metadata: no confidential ingredient list, formula quantities, material prices, laboratory observations or customer details.</div>'+s.blocks.map(b=>table(...b)).join('');}
async function init(){
 try{
  const {data:{session},error:authError}=await supabase.auth.getSession();
  if(authError||!session?.user)throw Error("Sign in to the SASV Utilities Hub first.");
  const {data:access,error:accessError}=await supabase.rpc("app_has_permission",{p_target:"module:erp-reviewer-overview",p_mode:"view"});
  if(accessError||access!==true)throw Error("ERP reviewer access has not been granted to this account.");
  const {data,error}=await supabase.rpc("erp_external_reviewer_overview");
  if(error)throw Error(error.message||"The reference could not be loaded.");
  snapshot=data;status.textContent="Approved live reference data • Read-only";tabs.hidden=false;panel.hidden=false;
  tabs.innerHTML=sections.map(s=>'<button type="button" data-id="'+esc(s.id)+'" aria-selected="false">'+esc(s.title)+'</button>').join('');
  tabs.addEventListener("click",e=>{const b=e.target.closest("button[data-id]");if(!b)return;const s=sections.find(x=>x.id===b.dataset.id);if(s)show(s);});
  show(sections[0]);
 }catch(e){status.textContent="Access unavailable: "+(e.message||String(e));}
}
init();