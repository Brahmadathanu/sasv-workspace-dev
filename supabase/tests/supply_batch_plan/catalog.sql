select p.oid::regprocedure::text, pg_get_userbyid(p.proowner), p.proacl, p.prosecdef, p.proconfig,
       encode(sha256(convert_to(pg_get_functiondef(p.oid), 'UTF8')), 'hex')
from pg_proc p
where p.oid in (
 'public.batch_plan_apply_guard()'::regprocedure, 'public.trg_bpb_edit_guard()'::regprocedure,
 'public.map_batch_to_bmr(bigint,bigint)'::regprocedure, 'public.map_plan_batch_to_bmr(bigint,bigint,uuid)'::regprocedure,
 'public.map_batch_to_bmr_by_bn(bigint,text)'::regprocedure, 'public.map_plan_batch_to_bnr_by_bn(bigint,text)'::regprocedure)
order by 1;
select c.relname, c.relacl, c.reloptions, pg_get_userbyid(c.relowner),
       pg_get_viewdef(c.oid,true)
from pg_class c where c.oid='public.v_batch_plan_batches_status'::regclass;
select pg_get_triggerdef(t.oid) from pg_trigger t
where not t.tgisinternal and t.tgrelid in ('public.batch_plan_headers'::regclass, 'public.batch_plan_batches'::regclass,
                                         'public.batch_plan_lines'::regclass)
order by 1;
select 'candidate artifacts', to_regprocedure('app_private.batch_plan_commencement(bigint)'),
       to_regclass('public.ix_dwl_plan_chronology_identity'),
       to_regclass('public.ix_bmr_plan_chronology_number'),
       to_regclass('public.ix_products_plan_chronology_name'),
       to_regprocedure('public.trg_bpl_editable_header()'),
       exists(select 1 from pg_constraint where conname='batch_plan_applied_window_no_overlap');
