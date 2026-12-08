-- C1 rollback definitions (captured 2026-12-08 before activation). NOT applied. Each block is independent; run in a transaction.
-- Client rollback needs no SQL: open any module with ?inventoryPreview=legacy, or revert the C1 merge commit / redeploy the previous Netlify build.
-- Server tables, evidence and cron 51/70-76 are never rolled back.

-- R1. Integrity recorder off cron 75 (restores the pre-C1 command; exception view/functions may stay, they only read).
select cron.alter_job(75, command := 'select app_private.recover_inv_extraction()');

-- R2. Indent priority back to the pre-C1 MOS scoring (unavailable MOS: 70 with zero or missing stock, 20 otherwise).
--     The view keeps its appended mos_status column (a view cannot lose a column without a drop); consumers ignore it.
do $$
declare v text; f text; v2 text; f2 text;
begin
  v := pg_get_viewdef('public.v_proc_indent_priority_system'::regclass);
  v2 := replace(v, 'WHEN ((mos.mos_months IS NULL) OR COALESCE(mos.missing_stock_record, true)) THEN 50',
                   'WHEN ((mos.mos_months IS NULL) AND (COALESCE(mos.stock_qty, (0)::numeric) = (0)::numeric)) THEN 70');
  if v2 = v then raise exception 'rollback view anchor A not found'; end if;
  v := v2; v2 := replace(v, 'WHEN (mos.mos_months IS NULL) THEN 50', 'WHEN (mos.mos_months IS NULL) THEN 20');
  if v2 = v then raise exception 'rollback view anchor B not found'; end if;
  execute 'create or replace view public.v_proc_indent_priority_system as ' || rtrim(v2, E'; \n');
  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='proc_build_indent_priority_generation_internal';
  f2 := replace(f, E'case when x.mos_months is null or coalesce(x.missing_stock_record,true) then 50\n           when x.mos_months<=0.5 then 100',
                   E'case when x.mos_months is null and coalesce(x.stock_qty,0)=0 then 70\n           when x.mos_months is null then 20 when x.mos_months<=0.5 then 100');
  if f2 = f then raise exception 'rollback function anchor not found'; end if;
  execute f2;
end $$;

-- R3. Demand-scope fingerprint back to v1 (ONLY if v2 is shown defective: this re-exposes the all-rates-withheld failure on any unrelated item creation).
--     Restores recorded v1 hashes from the audit table and points the hash function at the v1 body.
update public.inv_movement_demand_scope s
   set master_hash = a.old_hash, fingerprint_version = 1
  from (select distinct on (company,voucher_guid,line_key) company,voucher_guid,line_key,old_hash
          from public.inv_movement_demand_scope_fingerprint_audit where old_version=1 and new_version=2
         order by company,voucher_guid,line_key,id) a
 where s.company=a.company and s.voucher_guid=a.voucher_guid and s.line_key=a.line_key and s.fingerprint_version=2;
-- the v1 hashes of the 26 rows were computed before the 2850-style item creation; they remain stale under v1 until re-stamped by evidence.
create or replace function public.inv_movement_scope_master_hash(p_name text,p_items bigint[],p_category text,p_group text)
returns text language sql stable set search_path=pg_catalog,public as $$ select public.inv_movement_scope_master_hash_v1(p_name,p_items,p_category,p_group,null) $$;

-- Captured grants (verify after any rollback):
--  canonical RPCs (authenticated + service_role execute, no anon/PUBLIC): inv_explorer_overview_canonical_preview, inv_explorer_consumption_canonical_preview,
--    inv_material_rates_canonical_preview, proc_pec_ccf_pr_canonical_preview, proc_pec_jit_mrp_plan_canonical_preview
--  v_inv_integrity_exceptions, app_private.inv_integrity_exceptions(): service_role only
--  v_proc_indent_priority_system: postgres, anon=m, authenticated=rm, service_role (unchanged by C1)
