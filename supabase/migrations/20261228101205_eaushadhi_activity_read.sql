create or replace function public.rpc_eaushadhi_activity_v1(
  p_search text default null, p_kind text default null, p_person uuid default null,
  p_from date default null, p_to date default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare v_out jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  with a as (
    select e.actor_user_id actor, e.occurred_at at, e.entity_table t, e.entity_key k, e.action act,
           e.new_data n, e.old_data o, coalesce(e.new_data, e.old_data) d
      from regulatory.audit_event e
     where e.actor_user_id is not null
  ), ev as (
    select actor, at, k,
      case when t in ('eaushadhi_product_review','product_dossier','product_controlled_declaration','product_pharmacological_action','eaushadhi_product_action_review') then 'details'
           when t = 'eaushadhi_product_classification_review' then 'classification'
           when t in ('eaushadhi_line_review','source_composition_line','eaushadhi_formulation_revision') then 'composition'
           when t = 'product_document' then 'documents'
           when t = 'eaushadhi_product_workflow' and n->>'entry_status' is not distinct from o->>'entry_status' then 'approval'
           when t in ('eaushadhi_product_workflow','eaushadhi_worker_run','eaushadhi_composition_run','eaushadhi_composition_stage','eaushadhi_portal_entry_gate') then 'portal'
           else 'lists' end kind,
      case t when 'eaushadhi_product_review' then
                  case when n->>'portal_review_status' is distinct from o->>'portal_review_status' and n->>'review_status' is not distinct from o->>'review_status' then 'Portal text' else 'Product Details' end
             when 'product_dossier' then 'Product Details'
             when 'product_controlled_declaration' then 'Controlled declarations'
             when 'product_pharmacological_action' then 'Pharmacological actions'
             when 'eaushadhi_product_action_review' then 'Pharmacological actions'
             when 'eaushadhi_product_classification_review' then 'Classification'
             when 'eaushadhi_line_review' then 'Composition line'
             when 'source_composition_line' then 'Composition line'
             when 'eaushadhi_formulation_revision' then 'Formulation'
             when 'product_document' then 'Document'
             when 'eaushadhi_product_workflow' then case when n->>'entry_status' is not distinct from o->>'entry_status' then 'Product' else 'Portal entry' end
             when 'eaushadhi_worker_run' then 'Portal entry'
             when 'eaushadhi_composition_run' then 'Portal entry'
             when 'eaushadhi_composition_stage' then 'Portal entry'
             when 'eaushadhi_portal_entry_gate' then 'Portal entry switch'
             when 'ingredient_identity' then 'Ingredient list'
             else 'Reference and portal lists' end subject,
      case when t = 'eaushadhi_formulation_revision' then 'reopened'
           when t = 'product_document' then 'added'
           when t = 'eaushadhi_portal_entry_gate' then case when (n->>'enabled')::boolean then 'turned on' else 'turned off' end
           when coalesce(n->>'review_status', n->>'verification_status') = 'VERIFIED'
                and coalesce(o->>'review_status', o->>'verification_status') is distinct from 'VERIFIED' then 'approved'
           when coalesce(o->>'review_status', o->>'verification_status') = 'VERIFIED'
                and coalesce(n->>'review_status', n->>'verification_status') is distinct from 'VERIFIED' then 'reopened'
           when t = 'eaushadhi_product_review' and n->>'portal_review_status' = 'VERIFIED' and o->>'portal_review_status' is distinct from 'VERIFIED' then 'approved'
           when act = 'INSERT' then 'added'
           else 'saved' end verb,
      nullif(case when t = 'source_composition_line' then d->>'matched_product_id' else d->>'product_id' end, '')::integer pid
    from a
    where not (t = 'eaushadhi_product_classification_review' and act = 'INSERT' and n->>'review_status' = 'PENDING')
      and act <> 'DELETE'
      and t not in ('formulation_line','formulation_line_evidence','formulation_version','document_asset')
    union all
    select q.actor, q.recorded_at, q.preparation_id::text, 'qc', 'QC Register',
           case when q.event_type ilike '%REOPEN%' then 'reopened' when q.event_type ilike '%VERIF%' then 'approved' else 'saved' end,
           p.product_id
      from regulatory.eaushadhi_qc_preparation_event q
      join regulatory.eaushadhi_qc_preparation p on p.preparation_id = q.preparation_id
     where q.actor is not null
    union all
    select r.registered_by, r.registered_at, r.reservation_id::text,
           case when r.document_kind = 'STABILITY_REPORT' then 'qc' else 'documents' end,
           case when r.document_kind = 'STABILITY_REPORT' then 'Stability report'
                when r.shared_heading is not null then 'Shared approved copy' else 'Approved product copy' end,
           'uploaded', r.product_id
      from regulatory.eaushadhi_qc_report_reservation r
     where r.status = 'REGISTERED' and r.registered_by is not null
    union all
    select o.opened_by, o.opened_at, o.reopen_id::text, 'approval', 'Product', 'reopened', o.product_id
      from regulatory.eaushadhi_product_reopen o
  ), marked as (
    select ev.*, case when at - lag(at) over w <= interval '10 minutes' then 0 else 1 end fresh
      from ev window w as (partition by actor, pid, kind, subject, verb order by at)
  ), numbered as (
    select marked.*, sum(fresh) over (partition by actor, pid, kind, subject, verb order by at) grp from marked
  ), g as (
    select actor, pid, kind, subject, verb, max(at) at, count(distinct k) items
      from numbered group by actor, pid, kind, subject, verb, grp
  ), named as (
    select g.*, pr.item product_name, coalesce(nullif(btrim(pf.full_name), ''), 'Unnamed user') person,
           case when g.subject = 'Composition line' and g.items > 1 then 'Composition: ' || g.items || ' lines ' || g.verb
                else g.subject || ': ' || g.verb end what
      from g
      left join public.products pr on pr.id = g.pid
      left join public.profiles pf on pf.id = g.actor
  ), f as (
    select * from named
     where (p_kind is null or p_kind = '' or kind = p_kind)
       and (p_person is null or actor = p_person)
       and (p_from is null or (at at time zone 'Asia/Kolkata')::date >= p_from)
       and (p_to is null or (at at time zone 'Asia/Kolkata')::date <= p_to)
       and (p_search is null or btrim(p_search) = '' or product_name ilike '%' || btrim(p_search) || '%' or pid::text = btrim(p_search))
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', actor, 'name', person) order by person)
                          from (select distinct actor, person from named) x), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'product_id', pid, 'product_name', product_name, 'what', what, 'kind', kind, 'person', person) order by at desc, pid, what)
                         from (select * from f order by at desc, pid, what
                               limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) y), '[]'::jsonb))
    into v_out;
  return v_out;
end;
$function$;
revoke all on function public.rpc_eaushadhi_activity_v1(text, text, uuid, date, date, integer, integer) from public, anon;
grant execute on function public.rpc_eaushadhi_activity_v1(text, text, uuid, date, date, integer, integer) to authenticated;
