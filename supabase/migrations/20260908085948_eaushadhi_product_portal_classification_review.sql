create table regulatory.eaushadhi_product_classification_review (
  product_id integer primary key references regulatory.eaushadhi_product_workflow(product_id) on delete cascade,
  suggested_product_type_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_product_type_option_id bigint references regulatory.portal_option(id) on delete restrict,
  suggested_product_category_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_product_category_option_id bigint references regulatory.portal_option(id) on delete restrict,
  suggested_product_subtype_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_product_subtype_option_id bigint references regulatory.portal_option(id) on delete restrict,
  selected_subtype_mode text not null default 'UNRESOLVED' check (selected_subtype_mode in ('UNRESOLVED','OPTION','BLANK')),
  review_status text not null default 'PENDING' check (review_status in ('PENDING','IN_REVIEW','VERIFIED')),
  suggestion_basis jsonb not null default '{}'::jsonb,
  review_notes text,
  row_version bigint not null default 1 check (row_version > 0),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint eaushadhi_product_classification_subtype_state_check check (
    (selected_subtype_mode = 'OPTION' and selected_product_subtype_option_id is not null)
    or (selected_subtype_mode = 'BLANK' and selected_product_subtype_option_id is null)
    or (selected_subtype_mode = 'UNRESOLVED' and selected_product_subtype_option_id is null)
  )
);

alter table regulatory.eaushadhi_product_classification_review enable row level security;
alter table regulatory.eaushadhi_product_classification_review force row level security;
create policy deny_direct_client_access
on regulatory.eaushadhi_product_classification_review
for all
to anon, authenticated
using (false)
with check (false);
grant select,insert,update,delete on regulatory.eaushadhi_product_classification_review to service_role;

insert into regulatory.eaushadhi_product_classification_review(
  product_id,
  suggested_product_type_option_id,
  suggested_product_category_option_id,
  suggestion_basis
)
select
  w.product_id,
  ptype.id,
  case when w.product_id = 262 then cat.id else null end,
  jsonb_strip_nulls(jsonb_build_object(
    'product_type_basis', case when ptype.id is not null then 'Exact governed SYSTEM + MEDICINE_CLASS to captured e-Aushadhi Product Type suggestion; human verification still required.' end,
    'product_category_basis', case when w.product_id = 262 and cat.id is not null then 'Karpooradi Thailam live authenticated capture observed Taila (Oil) selected under Ayurvedic Proprietary Medicine; suggestion only, not verified.' end,
    'subtype_basis', 'Portal Sub Type is a separate classification dimension; no internal dosage subtype is reused.'
  ))
from regulatory.eaushadhi_product_workflow w
join regulatory.product_dossier d on d.product_id=w.product_id
left join regulatory.controlled_term sys on sys.id=d.system_term_id
left join regulatory.controlled_term mc on mc.id=d.medicine_class_term_id
left join regulatory.portal_option ptype
  on ptype.portal_code='E_AUSHADHI'
 and ptype.domain_code='PRODUCT_TYPE'
 and ptype.is_active=true
 and ptype.label = case
   when sys.code='AYURVEDA' and mc.code='CLASSICAL' then 'Ayurvedic Classical Medicine'
   when sys.code='AYURVEDA' and mc.code='PROPRIETARY' then 'Ayurvedic Proprietary Medicine'
   when sys.code='SIDDHA' and mc.code='CLASSICAL' then 'Siddha Classical Medicine'
   when sys.code='SIDDHA' and mc.code='PROPRIETARY' then 'Siddha Proprietary Medicine'
   else null end
left join regulatory.portal_option cat
  on cat.portal_code='E_AUSHADHI'
 and cat.domain_code='PRODUCT_CATEGORY'
 and cat.parent_domain_code='PRODUCT_TYPE'
 and cat.parent_external_id='Ayurvedic Proprietary Medicine'
 and cat.external_id='Taila (Oil)'
 and cat.is_active=true;

create or replace view regulatory.v_eaushadhi_product_readiness as
with lr as (
  select product_id,
         count(*)::integer as composition_lines,
         count(*) filter (where review_status='VERIFIED')::integer as verified_lines,
         count(*) filter (where review_status<>'VERIFIED')::integer as pending_lines
  from regulatory.eaushadhi_line_review
  group by product_id
), issues as (
  select product_id,
         count(*) filter (where status in ('OPEN','IN_REVIEW') and severity='BLOCKER')::integer as open_blockers,
         count(*) filter (where status in ('OPEN','IN_REVIEW') and issue_code like 'PORTAL_%')::integer as open_portal_issues
  from regulatory.reconciliation_issue
  group by product_id
), classif as (
  select cr.product_id,
         cr.review_status,
         cr.selected_product_type_option_id,
         cr.selected_product_category_option_id,
         cr.selected_product_subtype_option_id,
         cr.selected_subtype_mode,
         (
           cr.review_status='VERIFIED'
           and cr.selected_product_type_option_id is not null
           and cr.selected_product_category_option_id is not null
           and cr.selected_subtype_mode in ('OPTION','BLANK')
           and (
             (cr.selected_subtype_mode='OPTION' and cr.selected_product_subtype_option_id is not null)
             or (cr.selected_subtype_mode='BLANK' and cr.selected_product_subtype_option_id is null)
           )
         ) as classification_review_complete
  from regulatory.eaushadhi_product_classification_review cr
)
select w.product_id,
       p.item as product_name,
       w.review_status,
       w.entry_status,
       coalesce(lr.composition_lines,0) as composition_lines,
       coalesce(lr.verified_lines,0) as verified_lines,
       coalesce(lr.pending_lines,0) as pending_lines,
       coalesce(i.open_blockers,0) as open_blockers,
       coalesce(i.open_portal_issues,0) as open_portal_issues,
       coalesce(dr.is_ready_for_product_entry,false) as dossier_ready,
       coalesce(lr.composition_lines,0)>0 and coalesce(lr.pending_lines,0)=0 as composition_review_complete,
       w.review_status='VERIFIED'
       and coalesce(lr.composition_lines,0)>0
       and coalesce(lr.pending_lines,0)=0
       and coalesce(i.open_blockers,0)=0
       and coalesce(dr.is_ready_for_product_entry,false)
       and coalesce(classif.classification_review_complete,false)
       and w.entry_status='NOT_STARTED' as is_ready_for_entry,
       coalesce(classif.classification_review_complete,false) as classification_review_complete,
       coalesce(classif.review_status,'PENDING') as classification_review_status
from regulatory.eaushadhi_product_workflow w
join public.products p on p.id=w.product_id
left join lr on lr.product_id=w.product_id
left join issues i on i.product_id=w.product_id
left join regulatory.v_product_dossier_readiness dr on dr.product_id=w.product_id
left join classif on classif.product_id=w.product_id;

create or replace function public.rpc_eaushadhi_worker_preflight(p_product_id integer)
returns jsonb
language plpgsql
security definer
set search_path to 'public','regulatory','pg_temp'
as $function$
declare
  v_ready regulatory.v_eaushadhi_product_readiness%rowtype;
  v_workflow regulatory.eaushadhi_product_workflow%rowtype;
  v_reasons text[] := array[]::text[];
  v_eligible boolean := false;
  v_has_readiness boolean := false;
begin
  perform public.rpc_eaushadhi_require_permission(true);
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode='22023',message='p_product_id must be a positive integer';
  end if;
  select * into v_workflow from regulatory.eaushadhi_product_workflow w where w.product_id=p_product_id;
  if not found then raise exception using errcode='P0002',message='e-Aushadhi product workflow not found'; end if;
  select * into v_ready from regulatory.v_eaushadhi_product_readiness r where r.product_id=p_product_id;
  v_has_readiness := found;
  if not v_has_readiness then
    v_reasons := array_append(v_reasons,'Readiness row is missing');
  else
    if coalesce(v_ready.is_ready_for_entry,false) is not true then v_reasons := array_append(v_reasons,'Product is not ready for portal entry'); end if;
    if coalesce(v_ready.composition_review_complete,false) is not true then v_reasons := array_append(v_reasons,'Composition review is incomplete'); end if;
    if coalesce(v_ready.classification_review_complete,false) is not true then v_reasons := array_append(v_reasons,'Portal product classification review is incomplete'); end if;
    if coalesce(v_ready.dossier_ready,false) is not true then v_reasons := array_append(v_reasons,'Dossier is not ready'); end if;
    if coalesce(v_ready.open_blockers,0)>0 then v_reasons := array_append(v_reasons,format('Open blockers: %s',v_ready.open_blockers)); end if;
    if coalesce(v_ready.open_portal_issues,0)>0 then v_reasons := array_append(v_reasons,format('Open portal issues: %s',v_ready.open_portal_issues)); end if;
  end if;
  if coalesce(v_workflow.entry_status,'NOT_STARTED') is distinct from 'NOT_STARTED' then
    v_reasons := array_append(v_reasons,format('ENTRY_STATUS_NOT_STARTABLE: %s',coalesce(v_workflow.entry_status,'NOT_STARTED')));
  end if;
  v_eligible := v_has_readiness and coalesce(v_ready.is_ready_for_entry,false) is true and coalesce(v_workflow.entry_status,'NOT_STARTED')='NOT_STARTED';
  return jsonb_build_object(
    'product_id',p_product_id,
    'eligible',v_eligible,
    'reasons',to_jsonb(v_reasons),
    'is_ready_for_entry',coalesce(v_ready.is_ready_for_entry,false),
    'review_status',coalesce(v_ready.review_status,v_workflow.review_status),
    'entry_status',v_workflow.entry_status,
    'composition_lines',v_ready.composition_lines,
    'verified_lines',v_ready.verified_lines,
    'pending_lines',v_ready.pending_lines,
    'open_blockers',v_ready.open_blockers,
    'open_portal_issues',v_ready.open_portal_issues,
    'dossier_ready',v_ready.dossier_ready,
    'composition_review_complete',v_ready.composition_review_complete,
    'classification_review_complete',v_ready.classification_review_complete,
    'classification_review_status',v_ready.classification_review_status,
    'workflow_row_version',v_workflow.row_version,
    'portal_product_ref',v_workflow.portal_product_ref
  );
end;
$function$;