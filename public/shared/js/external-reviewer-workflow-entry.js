import { supabase } from "./supabaseClient.js";
import { installHomeNavigation, homeButtonHtml } from "./sasv-home-nav.js";
const safe=value=>String(value??"—").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const presentations={
  "production-route-manager":{
    title:"Production Route Manager — Read-only Reviewer View",
    description:"Live route family, version, sequence, mandatory and controlled-repeat/skip structure. No write or route approval capability.",
    tables:[["Route Families","families",["id","family_code","family_name","status"]],
      ["Versioned Routes","routes",["id","route_family_id","route_code","route_name","route_version","status"]],
      ["Ordered Route Steps","steps",["family_route_id","sequence_no","step_key","behaviour_code","is_mandatory","allows_repeat","allows_skip_with_approval"]]]},
  "costing-control-center":{
    title:"Costing Control Center — Process & Governance",
    description:"Stages, review lifecycle and period status. No pricing, rupee totals, cost pools, rates or refresh actions.",
    tables:[["Costing Pipeline Stages","stages",["stage_order","stage_code","stage_name","stage_description","is_active"]],
      ["Costing Period Governance","periods",["period_start","period_end","status","valuation_date_status"]],
      ["Recent Refresh States","runs",["period_start","requested_scope","overall_status","material_snapshot_status","cost_build_status","cost_sheet_status","control_status","final_snapshot_status"]]]},
  "material-cost-manager":{
    title:"Material Cost Manager — Review Workflow",
    description:"Status categories and counted material review exceptions. Individual rates, supplier details and stock item pricing are withheld.",
    tables:[["Material Review Groups","review_groups",["period_start","material_line_status","material_issue_code","bom_source","issue_line_count","affected_product_count","affected_sku_count"]],
      ["Review Coverage by Period","coverage",["period_start","review_groups","affected_lines"]]]},
  "cost-build-manager":{
    title:"Cost Build Manager — Cost-sheet Structure",
    description:"Names of cost-sheet sections and workflow status only, without individual costs, sale prices or valuation amounts.",
    tables:[["Cost Sheet Component Sections","cost_sheet_sections",["section_title","defined_line_types","affected_products"]],
      ["Cost Sheet Workflow States","cost_sheet_statuses",["period_start","cost_sheet_status","sku_records"]]]},
  "view-logs":{
    title:"View Logs — Restricted Production Activity",
    description:"Read-only batch/process timeline. Confidential remarks, operator identities and internal lab references are excluded.",
    tables:[["Recent Production Events","recent_work",["log_date","item","batch_number","activity","status","started_on","due_date","completed_on"]],
      ["Work Log States","work_statuses",["status","entries"]]]},
  "wip-stock":{
    title:"WIP Stock — Restricted Production Pipeline",
    description:"Recorded incomplete work-log entries; not a certified physical WIP valuation or audit of stock on hand.",
    tables:[["Incomplete Operations","open_work",["log_date","item","batch_number","activity","status","started_on","due_date"]],
      ["Pipeline States","work_statuses",["status","entries"]]]}
};
function table(title,rows,cols){
 const data=Array.isArray(rows)?rows:[];
 return '<h3>'+safe(title)+' <small>('+data.length+' rows)</small></h3>'+
 (!data.length?'<p>No records available for this section.</p>':
 '<div style="max-height:430px;overflow:auto"><table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>'+
 cols.map(k=>'<th style="padding:9px;border-bottom:1px solid #ddd;text-align:left;white-space:nowrap">'+safe(k.replace(/_/g," "))+'</th>').join("")+
 '</tr></thead><tbody>'+data.map(row=>'<tr>'+cols.map(k=>'<td style="padding:8px;border-bottom:1px solid #eee">'+safe(row[k])+'</td>').join("")+'</tr>').join("")+
 '</tbody></table></div>');
}
function display(moduleKey,data){
 installHomeNavigation();
 const def=presentations[moduleKey];
 document.body.innerHTML='<main style="max-width:1200px;margin:0 auto;padding:22px 18px;font:14px/1.55 Arial,sans-serif;color:#26384a">'+
 '<div style="margin-bottom:12px">'+homeButtonHtml()+'</div><h1 style="font-size:23px;margin-bottom:8px">'+safe(def.title)+'</h1><p>'+safe(def.description)+'</p>'+
 '<p style="padding:12px 14px;background:#f0f5f8;border-left:3px solid #54829e">'+safe(data.note)+'</p>'+
 def.tables.map(v=>'<section style="background:#fff;border:1px solid #dce4ed;margin:15px 0;padding:15px;border-radius:8px">'+table(v[0],data.data?.[v[1]],v[2])+'</section>').join("")+
 '</main>';
}
export async function launchExternalReviewerOrStaff(moduleKey,staffLaunch){
 const showError=message=>{installHomeNavigation();document.body.innerHTML='<main style="font:15px/1.5 Arial,sans-serif;padding:32px"><div style="margin-bottom:14px">'+homeButtonHtml()+'</div><h2>Access unavailable</h2><p>'+safe(message)+'</p></main>';};
 try{
  const {data:session,error:authError}=await supabase.auth.getSession();
  if(authError||!session?.session?.user){showError("Sign in to SASV Utilities Hub first.");return;}
  const {data:reviewer,error:reviewError}=await supabase.rpc("app_is_external_reviewer");
  if(reviewError){showError("Unable to verify reviewer restrictions.");return;}
  if(reviewer!==true){await staffLaunch();return;}
  const {data:payload,error:rpcError}=await supabase.rpc("erp_external_module_workflow",{p_module_key:moduleKey});
  if(rpcError){showError(rpcError.message||"Module is not approved for this reviewer.");return;}
  display(moduleKey,payload);
 }catch(error){showError(error?.message||"Unable to load this module.");}
}
