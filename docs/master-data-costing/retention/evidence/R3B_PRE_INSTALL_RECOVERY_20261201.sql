-- Exact pre-install recovery. Restore only if installation needs reversal; verify no dependent purge occurred.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
DO $check$
BEGIN
 IF to_regclass('costing_retention.retention_policy') IS NOT NULL
    OR EXISTS (SELECT FROM costing.costing_run_retention_ledger WHERE detail_state IN ('PURGE_IN_PROGRESS','DETAILS_PURGED')) THEN
  RAISE EXCEPTION 'Reader rollback requires an unused retention engine and no removed details';
 END IF;
 IF md5(pg_get_functiondef('costing_retention.fn_verify_run_details(bigint,boolean)'::regprocedure))
      IS DISTINCT FROM '7877b7aa4df9701894d7711fa12bd040' THEN
  RAISE EXCEPTION 'Reader rollback verifier drift';
 END IF;
 IF (SELECT count(*) FROM costing_retention.read_guard_manifest)<>20 OR
    (SELECT count(*) FROM costing_retention.read_guard_manifest m
     JOIN pg_namespace n ON n.nspname=m.schema_name
     JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=m.function_name
     WHERE EXISTS (SELECT FROM costing_retention.read_guard_receipt r
         WHERE r.schema_name=m.schema_name AND r.function_name=m.function_name
           AND r.identity_args=pg_get_function_identity_arguments(p.oid) AND r.outcome='INSTALLED'
           AND r.md5_after=md5(pg_get_functiondef(p.oid))))<>20
 THEN RAISE EXCEPTION 'Reader rollback installed definitions drifted'; END IF;
END $check$;
-- costing.fn_resolve_material_trace_selected_run(p_period_start date, p_valuation_date date, p_refresh_run_id bigint); owner=postgres; acl={postgres=X/postgres}; md5=2ca2eca38312b9431e4e653579925532
CREATE OR REPLACE FUNCTION costing.fn_resolve_material_trace_selected_run(p_period_start date, p_valuation_date date DEFAULT NULL::date, p_refresh_run_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(period_start date, valuation_date date, refresh_run_id bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'costing', 'public', 'pg_temp'
AS $function$
DECLARE
  v_period date;
  v_has_valuation boolean;
  v_has_run boolean;
BEGIN
  IF p_period_start IS NULL THEN
    RAISE EXCEPTION 'p_period_start is required';
  END IF;

  v_period := date_trunc('month', p_period_start)::date;
  v_has_valuation := p_valuation_date IS NOT NULL;
  v_has_run := p_refresh_run_id IS NOT NULL;

  IF v_has_valuation <> v_has_run THEN
    RAISE EXCEPTION
      'Material Trace exact-run identity requires both p_valuation_date and p_refresh_run_id';
  END IF;

  IF NOT v_has_valuation THEN
    RETURN QUERY
    SELECT
      r.period_start,
      r.valuation_date,
      r.refresh_run_id
    FROM costing.v_current_successful_costing_refresh_run r
    WHERE r.period_start = v_period
    LIMIT 1;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    r.period_start,
    r.valuation_date,
    r.id
  FROM costing.costing_refresh_run r
  WHERE r.period_start = v_period
    AND r.valuation_date = p_valuation_date
    AND r.id = p_refresh_run_id
    AND r.overall_status = 'SUCCESS'
    AND r.valuation_context_source = 'CAPTURED_AT_REQUEST';

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'No governed successful costing refresh run matches the requested exact-run identity';
  END IF;
END;
$function$;

-- costing.fn_resolve_materials_stores_explain_selected_run(p_period_start date, p_valuation_date date, p_refresh_run_id bigint); owner=postgres; acl={postgres=X/postgres}; md5=425f74643e302a88fd8dcfd3e30efff4
CREATE OR REPLACE FUNCTION costing.fn_resolve_materials_stores_explain_selected_run(p_period_start date, p_valuation_date date DEFAULT NULL::date, p_refresh_run_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(period_start date, valuation_date date, refresh_run_id bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'costing', 'public', 'pg_temp'
AS $function$
declare
  v_period date;
  v_has_valuation boolean;
  v_has_run boolean;
begin
  if p_period_start is null then
    raise exception 'p_period_start is required';
  end if;

  v_period := date_trunc('month', p_period_start)::date;
  v_has_valuation := p_valuation_date is not null;
  v_has_run := p_refresh_run_id is not null;

  if v_has_valuation <> v_has_run then
    raise exception 'Materials / Stores Explain exact-run identity requires both p_valuation_date and p_refresh_run_id';
  end if;

  if not v_has_valuation then
    return query
    select r.period_start, r.valuation_date, r.refresh_run_id
    from costing.v_current_successful_costing_refresh_run r
    where r.period_start = v_period
    limit 1;
    return;
  end if;

  return query
  select r.period_start, r.valuation_date, r.id
  from costing.costing_refresh_run r
  where r.period_start = v_period
    and r.valuation_date = p_valuation_date
    and r.id = p_refresh_run_id
    and r.overall_status = 'SUCCESS'
    and r.valuation_context_source = 'CAPTURED_AT_REQUEST';

  if not found then
    raise exception 'No governed successful costing refresh run matches the requested Materials / Stores Explain exact-run identity';
  end if;
end;
$function$;

-- costing.fn_resolve_qc_explain_selected_run(p_period_start date, p_valuation_date date, p_refresh_run_id bigint); owner=postgres; acl={postgres=X/postgres}; md5=03656d6c3b7923a589b8281fb04f6458
CREATE OR REPLACE FUNCTION costing.fn_resolve_qc_explain_selected_run(p_period_start date, p_valuation_date date DEFAULT NULL::date, p_refresh_run_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(period_start date, valuation_date date, refresh_run_id bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'costing', 'public', 'pg_temp'
AS $function$
declare
  v_period date;
  v_has_valuation boolean;
  v_has_run boolean;
begin
  if p_period_start is null then
    raise exception 'p_period_start is required';
  end if;

  v_period := date_trunc('month', p_period_start)::date;
  v_has_valuation := p_valuation_date is not null;
  v_has_run := p_refresh_run_id is not null;

  if v_has_valuation <> v_has_run then
    raise exception 'QC Explain exact-run identity requires both p_valuation_date and p_refresh_run_id';
  end if;

  if not v_has_valuation then
    return query
    select r.period_start, r.valuation_date, r.refresh_run_id
    from costing.v_current_successful_costing_refresh_run r
    where r.period_start = v_period
    limit 1;
    return;
  end if;

  return query
  select r.period_start, r.valuation_date, r.id
  from costing.costing_refresh_run r
  where r.period_start = v_period
    and r.valuation_date = p_valuation_date
    and r.id = p_refresh_run_id
    and r.overall_status = 'SUCCESS'
    and r.valuation_context_source = 'CAPTURED_AT_REQUEST';

  if not found then
    raise exception 'No governed successful costing refresh run matches the requested QC Explain exact-run identity';
  end if;
end;
$function$;

-- costing_retention.fn_verify_run_details(p_run bigint, p_mark boolean); owner=postgres; acl={postgres=X/postgres}; md5=4e15d21a7ce711906d58c7b477b1e2b9
CREATE OR REPLACE FUNCTION costing_retention.fn_verify_run_details(p_run bigint, p_mark boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'costing', 'costing_retention'
 SET statement_timeout TO '180s'
AS $function$
DECLARE l costing.costing_run_retention_ledger; r costing.costing_refresh_run; v_fp bigint; v_tables int; v_drift int; v_rows bigint; v_ev jsonb; v_reason text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('costing-retention-verify:'||p_run::text,0));
 SELECT * INTO l FROM costing.costing_run_retention_ledger WHERE refresh_run_id=p_run FOR UPDATE;
 SELECT * INTO r FROM costing.costing_refresh_run WHERE id=p_run;
 IF l.refresh_run_id IS NULL OR r.id IS NULL THEN RETURN jsonb_build_object('verified',false,'run',p_run,'reason','run is not registered'); END IF;
 IF l.detail_state='DETAILS_AVAILABLE' THEN RETURN jsonb_build_object('verified',true,'run',p_run,'already',true,'evidence',l.detail_verification_evidence); END IF;
 IF l.detail_state<>'DETAILS_UNVERIFIED' THEN RETURN jsonb_build_object('verified',false,'run',p_run,'reason','state is '||l.detail_state||'; only unverified successful runs can be verified'); END IF;
 IF r.overall_status<>'SUCCESS' OR r.valuation_context_source IS DISTINCT FROM 'CAPTURED_AT_REQUEST' OR r.finished_at IS NULL THEN
  v_reason:='run is not a finished successful governed run (status='||r.overall_status||', context='||coalesce(r.valuation_context_source,'null')||')';
 ELSE
  SELECT f.id INTO v_fp FROM costing.costing_run_fingerprint f WHERE f.refresh_run_id=p_run ORDER BY f.captured_at DESC,f.id DESC LIMIT 1;
  IF v_fp IS NULL THEN v_reason:='NO_FINGERPRINT_EVIDENCE: no captured run fingerprint exists for this run';
  ELSE
   SELECT count(*),count(*) FILTER (WHERE NOT v.matches) INTO v_tables,v_drift FROM costing.fn_verify_run_fingerprint(p_run) v;
   SELECT count(*) INTO v_rows FROM costing.v_sku_detailed_cost_sheet WHERE refresh_run_id=p_run;
   IF v_tables=0 THEN v_reason:='fingerprint re-verification compared no tables';
   ELSIF v_drift>0 THEN v_reason:='FINGERPRINT_DRIFT: '||v_drift||' of '||v_tables||' tables differ from the captured fingerprint';
   ELSIF v_rows=0 THEN v_reason:='cost sheet has no rows for this run';
   END IF;
  END IF;
 END IF;
 v_ev:=jsonb_build_object('fingerprint_id',v_fp,'tables_compared',v_tables,'tables_drifted',v_drift,'cost_sheet_rows',v_rows,'run_finished_at',r.finished_at,'verified_by',session_user);
 IF v_reason IS NOT NULL THEN
  IF p_mark THEN UPDATE costing.costing_run_retention_ledger SET last_blocker='VERIFY_FAILED: '||v_reason,last_preflight_at=clock_timestamp() WHERE refresh_run_id=p_run; END IF;
  RETURN jsonb_build_object('verified',false,'run',p_run,'reason',v_reason,'evidence',v_ev);
 END IF;
 IF p_mark THEN UPDATE costing.costing_run_retention_ledger SET detail_state='DETAILS_AVAILABLE',detail_verified_at=clock_timestamp(),detail_verification_evidence=v_ev,last_blocker=NULL WHERE refresh_run_id=p_run; END IF;
 RETURN jsonb_build_object('verified',true,'run',p_run,'evidence',v_ev,'marked',p_mark);
END $function$;

-- public.rpc_get_exact_run_cost_pool_reconciliation(p_period_start date, p_valuation_date date, p_refresh_run_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=a57dff64265d03df458c3b5a433147ed
CREATE OR REPLACE FUNCTION public.rpc_get_exact_run_cost_pool_reconciliation(p_period_start date, p_valuation_date date, p_refresh_run_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
begin
  perform public.require_permission('module:cost-build-manager',false);
  return costing.fn_exact_run_cost_pool_reconciliation(p_period_start,p_valuation_date,p_refresh_run_id);
end;
$function$;

-- public.rpc_get_monthly_allocation_driver_trace(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_sku_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=73bf765e81783d8af334c1fc98ec2385
CREATE OR REPLACE FUNCTION public.rpc_get_monthly_allocation_driver_trace(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_sku_id bigint)
 RETURNS TABLE(allocation_snapshot_id bigint, period_start date, valuation_date date, refresh_run_id bigint, run_overall_status text, valuation_context_source text, run_requested_at timestamp with time zone, run_started_at timestamp with time zone, run_finished_at timestamp with time zone, sku_id bigint, product_id bigint, product_name text, product_base_uom text, conversion_to_base numeric, pack_size numeric, pack_uom text, sku_base_qty_per_unit numeric, actual_sales_units_12m numeric, actual_sales_base_qty_12m numeric, actual_product_sales_units_12m numeric, actual_product_sales_base_qty_12m numeric, actual_company_sales_units_12m numeric, resolved_sales_units numeric, resolved_sales_base_qty numeric, resolved_product_sales_units numeric, resolved_product_sales_base_qty numeric, resolved_company_sales_units numeric, resolved_product_allocation_share numeric, monthly_allocation_units numeric, monthly_allocation_base_qty numeric, monthly_product_allocation_units numeric, monthly_product_allocation_base_qty numeric, monthly_company_allocation_units numeric, monthly_product_allocation_share numeric, monthly_driver_method text, monthly_driver_source text, monthly_driver_source_month date, monthly_driver_lookback_start date, monthly_driver_lookback_end date, monthly_driver_tied_month_count bigint, monthly_driver_status text, monthly_driver_note text, allocation_basis_status text, allocation_basis_source text, allocation_resolution_status text, allocation_resolution_note text, assumption_id bigint, assumption_basis text, assumption_effective_from date, assumption_effective_to date, default_policy_id bigint, default_policy_scenario text, default_policy_effective_from date, default_policy_effective_to date, snapshot_refreshed_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
    v_period_start date;
    v_run costing.costing_refresh_run%rowtype;
begin
    -- -------------------------------------------------------------
    -- Permission boundary
    -- -------------------------------------------------------------

    perform public.require_permission(
        'module:cost-sheet-review',
        false
    );

    if auth.uid() is null then
        raise exception
            'Authenticated user context is required.';
    end if;

    -- -------------------------------------------------------------
    -- Required inputs
    -- -------------------------------------------------------------

    if p_period_start is null then
        raise exception
            'Costing period is required.';
    end if;

    if p_valuation_date is null then
        raise exception
            'Valuation date is required.';
    end if;

    if p_refresh_run_id is null then
        raise exception
            'Refresh run ID is required.';
    end if;

    if p_sku_id is null then
        raise exception
            'SKU ID is required.';
    end if;

    v_period_start :=
        date_trunc(
            'month',
            p_period_start
        )::date;

    -- -------------------------------------------------------------
    -- Exact run validation
    -- -------------------------------------------------------------

    select r.*
    into v_run
    from costing.costing_refresh_run r
    where r.id = p_refresh_run_id;

    if not found then
        raise exception
            'Costing refresh run % does not exist.',
            p_refresh_run_id;
    end if;

    if v_run.period_start
       is distinct from v_period_start then
        raise exception
            'Requested period % does not match refresh run % period %.',
            v_period_start,
            p_refresh_run_id,
            v_run.period_start;
    end if;

    if v_run.valuation_date
       is distinct from p_valuation_date then
        raise exception
            'Requested valuation date % does not match refresh run % valuation date %.',
            p_valuation_date,
            p_refresh_run_id,
            v_run.valuation_date;
    end if;

    if v_run.overall_status
       is distinct from 'SUCCESS' then
        raise exception
            'Refresh run % is not successful; current status is %.',
            p_refresh_run_id,
            coalesce(
                v_run.overall_status,
                'NULL'
            );
    end if;

    if v_run.valuation_context_source
       is distinct from 'CAPTURED_AT_REQUEST' then
        raise exception
            'Refresh run % does not use captured-at-request valuation context.',
            p_refresh_run_id;
    end if;

    -- -------------------------------------------------------------
    -- Exact immutable snapshot row
    -- -------------------------------------------------------------

    if not exists (
        select 1
        from costing.sku_sales_allocation_basis_snapshot s
        where s.period_start = v_period_start
          and s.valuation_date = p_valuation_date
          and s.refresh_run_id = p_refresh_run_id
          and s.sku_id = p_sku_id
    ) then
        raise exception
            'No monthly allocation-driver snapshot exists for period %, valuation date %, refresh run %, SKU %.',
            v_period_start,
            p_valuation_date,
            p_refresh_run_id,
            p_sku_id;
    end if;

    if (
        select count(*)
        from costing.sku_sales_allocation_basis_snapshot s
        where s.period_start = v_period_start
          and s.valuation_date = p_valuation_date
          and s.refresh_run_id = p_refresh_run_id
          and s.sku_id = p_sku_id
    ) <> 1 then
        raise exception
            'Monthly allocation-driver snapshot is not unique for period %, valuation date %, refresh run %, SKU %.',
            v_period_start,
            p_valuation_date,
            p_refresh_run_id,
            p_sku_id;
    end if;

    return query
    select
        s.id,

        s.period_start,
        s.valuation_date,
        s.refresh_run_id,

        v_run.overall_status,
        v_run.valuation_context_source,
        v_run.requested_at,
        v_run.started_at,
        v_run.finished_at,

        s.sku_id,
        s.product_id,
        s.product_name,

        s.product_base_uom,
        s.conversion_to_base,
        s.pack_size,
        s.pack_uom,
        s.sku_base_qty_per_unit,

        s.actual_sales_units_12m,
        s.actual_sales_base_qty_12m,
        s.actual_product_sales_units_12m,
        s.actual_product_sales_base_qty_12m,
        s.actual_company_sales_units_12m,

        s.resolved_sales_units,
        s.resolved_sales_base_qty,
        s.resolved_product_sales_units,
        s.resolved_product_sales_base_qty,
        s.resolved_company_sales_units,
        s.resolved_product_allocation_share,

        s.monthly_allocation_units,
        s.monthly_allocation_base_qty,
        s.monthly_product_allocation_units,
        s.monthly_product_allocation_base_qty,
        s.monthly_company_allocation_units,
        s.monthly_product_allocation_share,

        s.monthly_driver_method,
        s.monthly_driver_source,
        s.monthly_driver_source_month,
        s.monthly_driver_lookback_start,
        s.monthly_driver_lookback_end,
        s.monthly_driver_tied_month_count,
        s.monthly_driver_status,
        s.monthly_driver_note,

        s.allocation_basis_status,
        s.allocation_basis_source,
        s.allocation_resolution_status,
        s.allocation_resolution_note,

        s.assumption_id,
        s.assumption_basis,
        s.assumption_effective_from,
        s.assumption_effective_to,

        s.default_policy_id,
        s.default_policy_scenario,
        s.default_policy_effective_from,
        s.default_policy_effective_to,

        s.refreshed_at

    from costing.sku_sales_allocation_basis_snapshot s

    where s.period_start = v_period_start
      and s.valuation_date = p_valuation_date
      and s.refresh_run_id = p_refresh_run_id
      and s.sku_id = p_sku_id;
end;
$function$;

-- public.rpc_get_product_sku_readiness(p_sku_id bigint, p_period_start date, p_context_type text, p_refresh_run_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=bd470e0ab649515a5afc74b2032c6ffe
CREATE OR REPLACE FUNCTION public.rpc_get_product_sku_readiness(p_sku_id bigint, p_period_start date, p_context_type text DEFAULT 'LIVE_AS_OF'::text, p_refresh_run_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
 v_context_type text:=upper(coalesce(nullif(btrim(p_context_type),''),'LIVE_AS_OF'));
 v_period date; v_val date; v_run bigint; v_run_status text; v_integrity text:='LIVE_GOVERNED_PERIOD';
 v_route_json jsonb; v_shared_json jsonb;
 v_sku record; v_bom record; v_route record; v_mrp record; v_sell record; v_batch record; v_sales record; v_control record;
 v_pm text; v_sm text; v_cf text; v_ev text; v_out text; v_sev text; v_dep jsonb:='[]'; v_base jsonb;
begin
 
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if not (
    public.app_has_permission('module:manage-products', 'view')
    or public.app_has_permission('module:costing-control-center', 'view')
  ) then
    raise exception 'Permission denied for module:manage-products or module:costing-control-center (edit=false)';
  end if;

 if p_sku_id is null then raise exception 'SKU ID is required'; end if;
 if v_context_type not in ('LIVE_AS_OF','EXACT_RUN') then raise exception 'Invalid context type %',p_context_type; end if;
 select s.id sku_id,s.product_id,s.pack_size,s.uom,s.is_active sku_is_active,s.is_sample,p.item product_name,p.status product_status,p.uom_base,p.conversion_to_base
 into v_sku from public.product_skus s join public.products p on p.id=s.product_id where s.id=p_sku_id;
 if not found then raise exception 'SKU % not found',p_sku_id; end if;

 if v_context_type='LIVE_AS_OF' then
  if p_period_start is null then raise exception 'Costing period start is required for LIVE_AS_OF'; end if;
  v_period:=date_trunc('month',p_period_start::timestamp)::date;
  select valuation_date into v_val from costing.cost_periods where period_start=v_period;
  if v_val is null then raise exception 'Governed valuation date is missing for period %',v_period; end if;
  if p_refresh_run_id is not null then raise exception 'Refresh run ID is not accepted for LIVE_AS_OF'; end if;
  select id,overall_status into v_run,v_run_status from costing.costing_refresh_run
   where period_start=v_period and valuation_date=v_val and overall_status='SUCCESS'
   order by finished_at desc nulls last,id desc limit 1;
 else
  if p_refresh_run_id is null then raise exception 'Refresh run ID is required for EXACT_RUN'; end if;
  select r.id,r.period_start,r.valuation_date,r.overall_status,
   case when exists(select 1 from costing.costing_refresh_run_stage st where st.refresh_run_id=r.id and (st.period_start is distinct from r.period_start or st.valuation_date is distinct from r.valuation_date)) then 'MISMATCH'
        when r.valuation_context_source='LEGACY_BACKFILL' then 'LEGACY_UNVERIFIED' else 'CONSISTENT' end
  into v_run,v_period,v_val,v_run_status,v_integrity from costing.costing_refresh_run r where r.id=p_refresh_run_id;
  if v_run is null then raise exception 'Refresh run % not found',p_refresh_run_id; end if;
  if p_period_start is not null and date_trunc('month',p_period_start::timestamp)::date<>v_period then raise exception 'Supplied period does not match refresh run context'; end if;
 end if;

 if v_context_type='LIVE_AS_OF' then
  select to_jsonb(x) into v_route_json from costing.fn_product_process_route_readiness(v_val) x where x.product_id=v_sku.product_id limit 1;
  v_shared_json:='[]'::jsonb;
  if v_run is not null then v_shared_json:=costing.fn_product_sku_readiness_shared_issues(v_val); end if;
  return costing.fn_product_sku_readiness_live_core(p_sku_id,v_period,v_val,v_run,v_route_json,v_shared_json);
 end if;
  select * into v_control from costing.sku_costing_control_status_snapshot c where c.sku_id=p_sku_id and c.refresh_run_id=v_run limit 1;
  v_pm:='UNKNOWN'; v_sm:=case when v_control.sku_id is not null and v_control.pack_size>0 and nullif(btrim(v_control.pack_uom),'') is not null then 'RESOLVED' else 'UNKNOWN' end;
  v_cf:=case when v_control.sku_id is null then 'UNKNOWN' when v_control.cost_sheet_status='BLOCKED' then 'BLOCKED' else 'RESOLVED' end;
  v_ev:=case when v_control.sku_id is null then 'UNKNOWN' when v_control.control_severity='BLOCKER' then 'BLOCKED' when v_control.control_severity='REVIEW_REQUIRED' then 'REVIEW_REQUIRED' when v_control.control_severity='READY' then 'READY' else 'UNKNOWN' end;
  v_dep:=jsonb_build_array(
   jsonb_build_object('dependency_code','PRODUCT_MASTER','label','Product master','scope','PRODUCT','dimension','MASTER_FOUNDATION','applicability','APPLICABLE','raw_status','UNKNOWN','resolution_source','NOT_FROZEN_IN_RUN','reason_code','NOT_FROZEN_IN_RUN','owner_module','MANAGE_PRODUCTS','recommended_ui_route','MANAGE_PRODUCTS','authority','EXACT_RUN_FROZEN_EVIDENCE_ONLY'),
   jsonb_build_object('dependency_code','SKU_PACK_IDENTITY','label','SKU pack identity','scope','SKU_EXACT_RUN','dimension','MASTER_FOUNDATION','applicability','APPLICABLE','raw_status',v_sm,'resolution_source',case when v_control.sku_id is null then 'NO_RUN_SNAPSHOT' else 'RUN_CONTROL_SNAPSHOT' end,'owner_module','MANAGE_PRODUCTS','recommended_ui_route','MANAGE_PRODUCTS','authority','costing.sku_costing_control_status_snapshot'),
   jsonb_build_object('dependency_code','MRP_POLICY','label','MRP policy','scope','SKU_EXACT_RUN','dimension','COSTING_FOUNDATION','applicability','APPLICABLE','raw_status',case when v_control.mrp_resolution_status='RESOLVED' then 'RESOLVED' when v_control.sku_id is null then 'UNKNOWN' else 'BLOCKED' end,'resolution_source','RUN_CONTROL_SNAPSHOT','owner_module','PRICING_POLICY_MANAGER','recommended_ui_route','MRP_GOVERNANCE','authority','costing.sku_costing_control_status_snapshot'),
   jsonb_build_object('dependency_code','SELLING_PRICE_POLICY','label','Selling-price/GST policy','scope','SKU_EXACT_RUN','dimension','COSTING_FOUNDATION','applicability','APPLICABLE','raw_status',case when v_control.selling_policy_resolution_status='RESOLVED' then 'RESOLVED' when v_control.sku_id is null then 'UNKNOWN' else 'BLOCKED' end,'resolution_source','RUN_CONTROL_SNAPSHOT','owner_module','PRICING_POLICY_MANAGER','recommended_ui_route','SELLING_SCHEME_POLICIES','authority','costing.sku_costing_control_status_snapshot'),
   jsonb_build_object('dependency_code','FINAL_COSTING_CONTROL','label','Final costing control','scope','SKU_EXACT_RUN','dimension','COSTING_OUTCOME','applicability','APPLICABLE','raw_status',coalesce(v_control.cost_sheet_status,'UNKNOWN'),'resolution_source',case when v_control.sku_id is null then 'NO_RUN_SNAPSHOT' else 'RUN_CONTROL_SNAPSHOT' end,'reason_code',v_control.first_control_status,'note',v_control.control_note,'owner_module','COSTING_CONTROL_CENTER','recommended_ui_route',v_control.recommended_ui_route,'authority','costing.sku_costing_control_status_snapshot')
  );

 v_out:=coalesce(v_control.cost_sheet_status,'UNKNOWN');
 v_sev:=case when v_cf='BLOCKED' or v_ev='BLOCKED' or v_control.control_severity='BLOCKER' then 'BLOCKER' when v_ev='REVIEW_REQUIRED' or v_control.control_severity='REVIEW_REQUIRED' then 'REVIEW_REQUIRED' when v_control.control_severity='READY' then 'READY' else 'UNKNOWN' end;
 v_base:=jsonb_build_object(
  'context',jsonb_build_object('context_type',v_context_type,'sku_id',p_sku_id,'product_id',v_sku.product_id,'period_start',v_period,'valuation_date',v_val,'refresh_run_id',case when v_context_type='EXACT_RUN' then v_run else null end,'run_status',v_run_status,'context_integrity_status',v_integrity),
  'lifecycle',case when v_context_type='LIVE_AS_OF' then jsonb_build_object('product_status',v_sku.product_status,'sku_is_active',v_sku.sku_is_active,'sku_is_sample',v_sku.is_sample) else jsonb_build_object('status','UNKNOWN','reason_code','NOT_FROZEN_IN_RUN') end,
  'identity',jsonb_build_object('product_name',v_sku.product_name,'pack_size',case when v_context_type='EXACT_RUN' and v_control.sku_id is not null then v_control.pack_size else v_sku.pack_size end,'pack_uom',case when v_context_type='EXACT_RUN' and v_control.sku_id is not null then v_control.pack_uom else v_sku.uom end),
  'summary',jsonb_build_object('product_master_foundation_status',v_pm,'sku_master_foundation_status',v_sm,'costing_foundation_status',v_cf,'evidence_quality_status',v_ev,'costing_outcome_status',v_out,'overall_severity',v_sev),
  'dependencies',v_dep,'shared_issues','[]'::jsonb,
  'downstream_control',case when v_control.sku_id is null then null else jsonb_build_object('first_control_status',v_control.first_control_status,'control_severity',v_control.control_severity,'recommended_ui_route',v_control.recommended_ui_route,'control_note',v_control.control_note,'material_costing_status',v_control.material_costing_status,'pm_costing_status',v_control.pm_costing_status,'manufacturing_cop_status',v_control.manufacturing_cop_status,'internal_loaded_cost_status',v_control.internal_loaded_cost_status,'pricing_bridge_status',v_control.pricing_bridge_status,'selling_price_bridge_status',v_control.selling_price_bridge_status,'cost_sheet_status',v_control.cost_sheet_status,'refresh_run_id',v_control.refresh_run_id) end);
 if v_run is not null then return costing.fn_product_sku_readiness_enrich(v_base,p_sku_id,v_period,v_val,v_run); end if;
 return v_base;
end $function$;

-- public.rpc_get_production_route_manager_exact_run_readiness(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_search text, p_readiness_status text, p_route_family_id bigint, p_product_group_id integer, p_limit integer, p_offset integer); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=ba75f9b2dd096b07a7f6c509669dc04e
CREATE OR REPLACE FUNCTION public.rpc_get_production_route_manager_exact_run_readiness(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_search text DEFAULT NULL::text, p_readiness_status text DEFAULT NULL::text, p_route_family_id bigint DEFAULT NULL::bigint, p_product_group_id integer DEFAULT NULL::integer, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
    v_limit integer := greatest(1, least(coalesce(p_limit,100),500));
    v_offset integer := greatest(coalesce(p_offset,0),0);
    v_period_start date := date_trunc('month',p_period_start)::date;
    v_run costing.costing_refresh_run%rowtype;
    v_result jsonb;
begin
    perform public.require_permission('module:production-route-manager',false);

    if p_period_start is null or p_valuation_date is null or p_refresh_run_id is null then
        raise exception 'period_start, valuation_date and refresh_run_id are required';
    end if;

    select * into v_run
    from costing.costing_refresh_run r
    where r.id=p_refresh_run_id;

    if not found then
        raise exception 'Costing refresh run % not found',p_refresh_run_id;
    end if;

    if v_run.period_start is distinct from v_period_start
       or v_run.valuation_date is distinct from p_valuation_date
       or v_run.valuation_context_source is distinct from 'CAPTURED_AT_REQUEST'
    then
        raise exception 'Exact-run readiness context does not match refresh run %',p_refresh_run_id;
    end if;

    with recipients as (
        select
            b.product_id,
            max(b.product_name) as product_name,
            max(b.product_base_uom) as product_base_uom,
            count(*)::integer as recipient_sku_count,
            max(b.monthly_product_allocation_base_qty) as monthly_product_base_qty,
            max(b.monthly_driver_status) as monthly_driver_status,
            count(*) filter(where b.assumption_id is null and b.default_policy_id is null)::integer as actual_source_sku_count,
            count(*) filter(where b.assumption_id is not null)::integer as assumption_source_sku_count,
            count(*) filter(where b.default_policy_id is not null)::integer as default_source_sku_count,
            jsonb_agg(
                jsonb_build_object(
                    'sku_id',b.sku_id,
                    'monthly_allocation_base_qty',b.monthly_allocation_base_qty,
                    'monthly_driver_method',b.monthly_driver_method,
                    'monthly_driver_source',b.monthly_driver_source,
                    'monthly_driver_source_month',b.monthly_driver_source_month,
                    'monthly_driver_status',b.monthly_driver_status,
                    'assumption_id',b.assumption_id,
                    'assumption_basis',b.assumption_basis,
                    'default_policy_id',b.default_policy_id,
                    'default_policy_scenario',b.default_policy_scenario
                ) order by b.sku_id
            ) as sku_quantity_evidence
        from costing.sku_sales_allocation_basis_snapshot b
        where b.period_start=v_period_start
          and b.valuation_date=p_valuation_date
          and b.refresh_run_id=p_refresh_run_id
        group by b.product_id
    ), batch_ref as (
        select distinct on (b.product_id)
            b.product_id,
            b.id as batch_size_ref_id,
            b.preferred_batch_size,
            b.min_batch_size,
            b.max_batch_size,
            b.effective_from as batch_size_effective_from
        from public.production_batch_size_ref b
        where b.is_active=true
          and b.effective_from<=p_valuation_date
        order by b.product_id,b.effective_from desc,b.id desc
    ), route_readiness as materialized (
        select *
        from costing.fn_product_process_route_readiness(p_valuation_date)
    ), enriched as (
        select
            r.product_id,
            r.product_name,
            p.status as product_status,
            r.product_base_uom,
            r.recipient_sku_count,
            c.id as category_id,
            c.category_name,
            sc.id as sub_category_id,
            sc.subcategory_name,
            pg.id as product_group_id,
            pg.group_name as product_group_name,
            r.monthly_product_base_qty,
            r.monthly_driver_status,
            r.actual_source_sku_count,
            r.assumption_source_sku_count,
            r.default_source_sku_count,
            r.sku_quantity_evidence,
            b.batch_size_ref_id,
            b.preferred_batch_size,
            b.min_batch_size,
            b.max_batch_size,
            b.batch_size_effective_from,
            case when b.preferred_batch_size>0 and r.monthly_product_base_qty>0
                 then r.monthly_product_base_qty/b.preferred_batch_size end as raw_batch_requirement,
            case when b.preferred_batch_size>0 and r.monthly_product_base_qty>0
                 then ceil(r.monthly_product_base_qty/b.preferred_batch_size)::bigint end as standard_batch_count,
            rr.route_family_id,
            rr.route_family_code,
            rr.route_family_name,
            rr.effective_family_route_id as family_route_id,
            rr.product_route_id,
            rr.effective_route_source,
            rr.route_family_assignment_source,
            rr.route_family_assignment_basis,
            rr.product_route_family_assignment_id,
            rr.product_group_route_family_mapping_id,
            rr.route_family_assignment_approval_reference,
            rr.route_status,
            rr.route_version,
            rr.evidence_status,
            rr.effective_from as route_effective_from,
            rr.effective_to as route_effective_to,
            rr.validation as route_validation,
            nullif(rr.validation->>'step_count','')::integer as effective_step_count,
            case
                when r.monthly_product_base_qty is null or r.monthly_product_base_qty<=0
                    then 'BLOCKED_NO_GOVERNED_MONTHLY_PRODUCT_QUANTITY'
                when r.monthly_driver_status='BLOCKED'
                    then 'BLOCKED_MONTHLY_QUANTITY_DRIVER'
                when b.batch_size_ref_id is null or b.preferred_batch_size is null or b.preferred_batch_size<=0
                    then 'BLOCKED_NO_EFFECTIVE_PREFERRED_BATCH_SIZE'
                when rr.readiness_status is null
                    then 'BLOCKED_NO_VALID_EFFECTIVE_ROUTE'
                when rr.readiness_status<>'READY'
                    then rr.readiness_status
                when r.monthly_driver_status='REVIEW_REQUIRED'
                    then 'REVIEW_REQUIRED_MONTHLY_QUANTITY_DRIVER'
                else 'READY'
            end as readiness_status,
            case
                when r.monthly_product_base_qty is null or r.monthly_product_base_qty<=0
                    then 'A positive governed monthly Product quantity is required.'
                when r.monthly_driver_status='BLOCKED'
                    then 'The exact-run monthly quantity driver is blocked.'
                when b.batch_size_ref_id is null or b.preferred_batch_size is null or b.preferred_batch_size<=0
                    then 'An effective positive preferred batch size is mandatory.'
                when rr.readiness_status is null
                    then 'A valid effective Product manufacturing route is mandatory.'
                when rr.readiness_status<>'READY'
                    then 'The effective Product manufacturing route is not ready.'
                when r.monthly_driver_status='REVIEW_REQUIRED'
                    then 'The route and batch foundation is calculable, but the monthly quantity source requires review.'
                else 'Exact-run route and batch foundation is ready.'
            end as readiness_note,
            case when rr.readiness_status is null or rr.readiness_status<>'READY'
                 then rr.validation->'errors' else '[]'::jsonb end as readiness_errors
        from recipients r
        join public.products p on p.id=r.product_id
        join public.sub_groups sg on sg.id=p.sub_group_id
        join public.product_groups pg on pg.id=sg.product_group_id
        join public.sub_categories sc on sc.id=pg.sub_category_id
        join public.categories c on c.id=sc.category_id
        left join batch_ref b on b.product_id=r.product_id
        left join route_readiness rr on rr.product_id=r.product_id
    ), filtered as (
        select *
        from enriched e
        where (p_readiness_status is null or e.readiness_status=p_readiness_status)
          and (p_route_family_id is null or e.route_family_id=p_route_family_id)
          and (p_product_group_id is null or e.product_group_id=p_product_group_id)
          and (
              nullif(btrim(p_search),'') is null
              or e.product_name ilike '%'||btrim(p_search)||'%'
              or e.product_group_name ilike '%'||btrim(p_search)||'%'
              or e.route_family_name ilike '%'||btrim(p_search)||'%'
              or e.category_name ilike '%'||btrim(p_search)||'%'
              or e.subcategory_name ilike '%'||btrim(p_search)||'%'
              or e.product_id::text=btrim(p_search)
          )
    ), page as (
        select *
        from filtered
        order by category_name,subcategory_name,product_group_name,product_name,product_id
        limit v_limit offset v_offset
    )
    select jsonb_build_object(
        'period_start',v_period_start,
        'valuation_date',p_valuation_date,
        'refresh_run_id',p_refresh_run_id,
        'total_count',(select count(*) from filtered),
        'limit',v_limit,
        'offset',v_offset,
        'status_counts',coalesce((
            select jsonb_object_agg(readiness_status,cnt order by readiness_status)
            from (select readiness_status,count(*) cnt from enriched group by readiness_status)s
        ),'{}'::jsonb),
        'data_quality_gate_status','DEFERRED_UNTIL_PIPELINE_COMPLETE',
        'rows',coalesce((
            select jsonb_agg(to_jsonb(p) order by p.category_name,p.subcategory_name,p.product_group_name,p.product_name,p.product_id)
            from page p
        ),'[]'::jsonb)
    ) into v_result;

    return v_result;
end;
$function$;

-- public.rpc_get_production_route_manager_workload_detail(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_product_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=81afd2f7272ced078a4f7707158218a1
CREATE OR REPLACE FUNCTION public.rpc_get_production_route_manager_workload_detail(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_product_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
    v_period_start date;
    v_run costing.costing_refresh_run%rowtype;
    v_result jsonb;
begin
    perform public.require_permission('module:production-route-manager',false);

    if p_period_start is null or p_valuation_date is null or p_refresh_run_id is null or p_product_id is null then
        raise exception 'period_start, valuation_date, refresh_run_id and product_id are required';
    end if;

    v_period_start := date_trunc('month',p_period_start)::date;

    select * into v_run from costing.costing_refresh_run r where r.id=p_refresh_run_id;
    if not found then raise exception 'Costing refresh run % not found',p_refresh_run_id; end if;
    if v_run.period_start is distinct from v_period_start
       or v_run.valuation_date is distinct from p_valuation_date
       or v_run.valuation_context_source is distinct from 'CAPTURED_AT_REQUEST' then
        raise exception 'Workload detail context does not match refresh run %',p_refresh_run_id;
    end if;

    with recipients as materialized (
        select
            b.product_id,
            max(b.product_name) as product_name,
            max(b.product_base_uom) as product_base_uom,
            max(b.monthly_product_allocation_base_qty) as monthly_product_base_qty,
            max(b.monthly_driver_status) as monthly_driver_status,
            count(*)::integer as recipient_sku_count,
            count(*) filter (where b.assumption_id is null and b.default_policy_id is null)::integer as actual_source_sku_count,
            count(*) filter (where b.assumption_id is not null)::integer as assumption_source_sku_count,
            count(*) filter (where b.default_policy_id is not null)::integer as default_source_sku_count,
            jsonb_agg(jsonb_build_object(
                'sku_id',b.sku_id,
                'monthly_allocation_base_qty',b.monthly_allocation_base_qty,
                'monthly_driver_method',b.monthly_driver_method,
                'monthly_driver_source',b.monthly_driver_source,
                'monthly_driver_source_month',b.monthly_driver_source_month,
                'monthly_driver_status',b.monthly_driver_status,
                'assumption_id',b.assumption_id,
                'assumption_basis',b.assumption_basis,
                'default_policy_id',b.default_policy_id,
                'default_policy_scenario',b.default_policy_scenario
            ) order by b.sku_id) as sku_quantity_evidence
        from costing.sku_sales_allocation_basis_snapshot b
        where b.period_start=v_period_start
          and b.valuation_date=p_valuation_date
          and b.refresh_run_id=p_refresh_run_id
          and b.product_id=p_product_id
        group by b.product_id
    ), batch_ref as (
        select distinct on (b.product_id)
            b.product_id,b.id as batch_size_ref_id,b.preferred_batch_size,b.min_batch_size,b.max_batch_size,b.effective_from
        from public.production_batch_size_ref b
        join recipients r on r.product_id=b.product_id
        where b.is_active=true and b.effective_from<=p_valuation_date
        order by b.product_id,b.effective_from desc,b.id desc
    ), route_context as (
        select r.product_id,
               costing.fn_resolve_route_family_for_product(r.product_id::integer,p_valuation_date) as route_family_id,
               costing.fn_resolve_effective_route_family_route(r.product_id::integer,p_valuation_date) as family_route_id,
               costing.fn_resolve_effective_product_process_route(r.product_id::integer,p_valuation_date) as product_route_id,
               costing.fn_validate_effective_product_process_route(r.product_id::integer,p_valuation_date) as route_validation
        from recipients r
    ), step_context as (
        select r.product_id,
               count(e.effective_step_key)::integer as effective_step_count,
               count(e.effective_step_key) filter (where e.direct_labour_scope='INCLUDE')::integer as direct_labour_include_step_count,
               count(e.effective_step_key) filter (where e.direct_labour_scope='SUPERVISION')::integer as direct_labour_supervision_step_count,
               count(e.effective_step_key) filter (where e.direct_labour_scope='EXCLUDE_OTHER_POOL')::integer as direct_labour_excluded_step_count,
               count(e.effective_step_key) filter (where e.production_overhead_scope='INCLUDE')::integer as production_overhead_include_step_count,
               count(e.effective_step_key) filter (where e.production_overhead_scope='PASSIVE')::integer as production_overhead_passive_step_count,
               count(e.effective_step_key) filter (where e.production_overhead_scope='EXCLUDE_OTHER_POOL')::integer as production_overhead_excluded_step_count,
               coalesce(jsonb_agg(jsonb_build_object(
                   'effective_step_key',e.effective_step_key,
                   'sequence_no',e.sequence_no,
                   'activity_id',e.activity_id,
                   'cost_centre_id',e.cost_centre_id,
                   'behaviour_code',e.behaviour_code,
                   'resource_class_code',e.resource_class_code,
                   'expected_occurrence_count',e.expected_occurrence_count,
                   'standard_cycle_count',e.standard_cycle_count,
                   'direct_labour_scope',e.direct_labour_scope,
                   'production_overhead_scope',e.production_overhead_scope,
                   'source_type',e.source_type,
                   'base_step_id',e.base_step_id,
                   'override_id',e.override_id
               ) order by e.sequence_no,e.effective_step_key) filter (where e.effective_step_key is not null),'[]'::jsonb) as step_evidence
        from recipients r
        left join lateral costing.fn_effective_product_process_steps(r.product_id::integer,p_valuation_date) e on true
        group by r.product_id
    ), final_row as (
        select
            r.*,
            c.id as category_id,c.category_name,
            sc.id as sub_category_id,sc.subcategory_name,
            pg.id as product_group_id,pg.group_name as product_group_name,
            b.batch_size_ref_id,b.preferred_batch_size,b.min_batch_size,b.max_batch_size,b.effective_from as batch_size_effective_from,
            case when b.preferred_batch_size>0 and r.monthly_product_base_qty>0 then r.monthly_product_base_qty/b.preferred_batch_size end as raw_batch_requirement,
            case when b.preferred_batch_size>0 and r.monthly_product_base_qty>0 then ceil(r.monthly_product_base_qty/b.preferred_batch_size)::bigint end as standard_batch_count,
            rc.route_family_id,rf.family_code as route_family_code,rf.family_name as route_family_name,
            rc.family_route_id,rc.product_route_id,rc.route_validation->>'route_source' as effective_route_source,rc.route_validation,
            coalesce(s.effective_step_count,0) as effective_step_count,
            coalesce(s.direct_labour_include_step_count,0) as direct_labour_include_step_count,
            coalesce(s.direct_labour_supervision_step_count,0) as direct_labour_supervision_step_count,
            coalesce(s.direct_labour_excluded_step_count,0) as direct_labour_excluded_step_count,
            coalesce(s.production_overhead_include_step_count,0) as production_overhead_include_step_count,
            coalesce(s.production_overhead_passive_step_count,0) as production_overhead_passive_step_count,
            coalesce(s.production_overhead_excluded_step_count,0) as production_overhead_excluded_step_count,
            coalesce(s.step_evidence,'[]'::jsonb) as step_evidence,
            case
                when r.monthly_product_base_qty is null or r.monthly_product_base_qty<=0 then 'BLOCKED_NO_GOVERNED_MONTHLY_PRODUCT_QUANTITY'
                when r.monthly_driver_status='BLOCKED' then 'BLOCKED_MONTHLY_QUANTITY_DRIVER'
                when b.batch_size_ref_id is null or b.preferred_batch_size is null or b.preferred_batch_size<=0 then 'BLOCKED_NO_EFFECTIVE_PREFERRED_BATCH_SIZE'
                when coalesce((rc.route_validation->>'valid')::boolean,false)=false then 'BLOCKED_NO_VALID_EFFECTIVE_ROUTE'
                when coalesce(s.effective_step_count,0)=0 then 'BLOCKED_NO_EFFECTIVE_ROUTE_STEPS'
                when r.monthly_driver_status='REVIEW_REQUIRED' then 'REVIEW_REQUIRED_MONTHLY_QUANTITY_DRIVER'
                else 'READY'
            end as foundation_status,
            case
                when r.monthly_product_base_qty is null or r.monthly_product_base_qty<=0 then 'A positive governed monthly Product quantity is required.'
                when r.monthly_driver_status='BLOCKED' then 'The exact-run monthly quantity driver is blocked.'
                when b.batch_size_ref_id is null or b.preferred_batch_size is null or b.preferred_batch_size<=0 then 'An effective positive preferred batch size is mandatory.'
                when coalesce((rc.route_validation->>'valid')::boolean,false)=false then 'A valid effective Product manufacturing route is mandatory.'
                when coalesce(s.effective_step_count,0)=0 then 'The effective route contains no usable steps.'
                when r.monthly_driver_status='REVIEW_REQUIRED' then 'The foundation is calculable but its monthly quantity source requires review.'
                else 'Shared standard batch-and-route foundation is ready for separate Direct Labour and Production Overhead factor lenses.'
            end as foundation_note
        from recipients r
        join public.products p on p.id=r.product_id
        join public.sub_groups sg on sg.id=p.sub_group_id
        join public.product_groups pg on pg.id=sg.product_group_id
        join public.sub_categories sc on sc.id=pg.sub_category_id
        join public.categories c on c.id=sc.category_id
        left join batch_ref b on b.product_id=r.product_id
        left join route_context rc on rc.product_id=r.product_id
        left join costing.production_route_family rf on rf.id=rc.route_family_id
        left join step_context s on s.product_id=r.product_id
    )
    select jsonb_build_object(
        'preview_only',true,
        'records_created',0,
        'monetary_allocation_created',false,
        'stage03_cutover_status','NOT_AUTHORISED_BY_THIS_GATE',
        'period_start',v_period_start,
        'valuation_date',p_valuation_date,
        'refresh_run_id',p_refresh_run_id,
        'product_id',p_product_id,
        'row',coalesce((select to_jsonb(final_row) from final_row),'{}'::jsonb)
    ) into v_result;

    if v_result->'row'='{}'::jsonb then
        raise exception 'Product % is not a recipient in refresh run %',p_product_id,p_refresh_run_id;
    end if;

    return v_result;
end;
$function$;

-- public.rpc_get_production_route_manager_workload_preview(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_search text, p_foundation_status text, p_quantity_driver_status text, p_route_family_id bigint, p_product_group_id integer, p_product_id integer, p_dl_scope_filter text, p_poh_scope_filter text, p_limit integer, p_offset integer); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=9fbf6b648a9ec1e29ae5f29a2643f836
CREATE OR REPLACE FUNCTION public.rpc_get_production_route_manager_workload_preview(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_search text DEFAULT NULL::text, p_foundation_status text DEFAULT NULL::text, p_quantity_driver_status text DEFAULT NULL::text, p_route_family_id bigint DEFAULT NULL::bigint, p_product_group_id integer DEFAULT NULL::integer, p_product_id integer DEFAULT NULL::integer, p_dl_scope_filter text DEFAULT NULL::text, p_poh_scope_filter text DEFAULT NULL::text, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
    v_period_start date;
    v_limit integer := greatest(1, least(coalesce(p_limit,100),500));
    v_offset integer := greatest(coalesce(p_offset,0),0);
    v_foundation_status text := nullif(upper(btrim(p_foundation_status)),'');
    v_quantity_status text := nullif(upper(btrim(p_quantity_driver_status)),'');
    v_dl_scope_filter text := nullif(upper(btrim(p_dl_scope_filter)),'');
    v_poh_scope_filter text := nullif(upper(btrim(p_poh_scope_filter)),'');
    v_run costing.costing_refresh_run%rowtype;
    v_result jsonb;
begin
    perform public.require_permission('module:production-route-manager',false);

    if p_period_start is null or p_valuation_date is null or p_refresh_run_id is null then
        raise exception 'period_start, valuation_date and refresh_run_id are required';
    end if;

    v_period_start := date_trunc('month',p_period_start)::date;

    select * into v_run
    from costing.costing_refresh_run r
    where r.id=p_refresh_run_id;

    if not found then
        raise exception 'Costing refresh run % not found',p_refresh_run_id;
    end if;

    if v_run.period_start is distinct from v_period_start
       or v_run.valuation_date is distinct from p_valuation_date
       or v_run.valuation_context_source is distinct from 'CAPTURED_AT_REQUEST' then
        raise exception 'Workload preview context does not match refresh run %',p_refresh_run_id;
    end if;

    if v_dl_scope_filter is not null and v_dl_scope_filter not in ('HAS_DL','NO_DL') then
        raise exception 'Invalid Direct Labour scope filter %',p_dl_scope_filter;
    end if;
    if v_poh_scope_filter is not null and v_poh_scope_filter not in ('HAS_POH','NO_POH') then
        raise exception 'Invalid Production Overhead scope filter %',p_poh_scope_filter;
    end if;

    with recipients as materialized (
        select
            b.product_id,
            max(b.product_name) as product_name,
            max(b.product_base_uom) as product_base_uom,
            max(b.monthly_product_allocation_base_qty) as monthly_product_base_qty,
            max(b.monthly_driver_status) as monthly_driver_status,
            count(*)::integer as recipient_sku_count,
            count(*) filter (where b.assumption_id is null and b.default_policy_id is null)::integer as actual_source_sku_count,
            count(*) filter (where b.assumption_id is not null)::integer as assumption_source_sku_count,
            count(*) filter (where b.default_policy_id is not null)::integer as default_source_sku_count
        from costing.sku_sales_allocation_basis_snapshot b
        where b.period_start=v_period_start
          and b.valuation_date=p_valuation_date
          and b.refresh_run_id=p_refresh_run_id
          and (p_product_id is null or b.product_id=p_product_id)
        group by b.product_id
    ), batch_ref as materialized (
        select distinct on (b.product_id)
            b.product_id,
            b.id as batch_size_ref_id,
            b.preferred_batch_size,
            b.min_batch_size,
            b.max_batch_size,
            b.effective_from
        from public.production_batch_size_ref b
        join recipients r on r.product_id=b.product_id
        where b.is_active=true
          and b.effective_from<=p_valuation_date
        order by b.product_id,b.effective_from desc,b.id desc
    ), route_context as materialized (
        select
            r.product_id,
            costing.fn_resolve_route_family_for_product(r.product_id::integer,p_valuation_date) as route_family_id,
            costing.fn_resolve_effective_route_family_route(r.product_id::integer,p_valuation_date) as family_route_id,
            costing.fn_resolve_effective_product_process_route(r.product_id::integer,p_valuation_date) as product_route_id,
            costing.fn_validate_effective_product_process_route(r.product_id::integer,p_valuation_date) as route_validation
        from recipients r
    ), step_context as materialized (
        select
            r.product_id,
            count(e.effective_step_key)::integer as effective_step_count,
            count(e.effective_step_key) filter (where e.direct_labour_scope='INCLUDE')::integer as direct_labour_include_step_count,
            count(e.effective_step_key) filter (where e.direct_labour_scope='SUPERVISION')::integer as direct_labour_supervision_step_count,
            count(e.effective_step_key) filter (where e.direct_labour_scope='EXCLUDE_OTHER_POOL')::integer as direct_labour_excluded_step_count,
            count(e.effective_step_key) filter (where e.production_overhead_scope='INCLUDE')::integer as production_overhead_include_step_count,
            count(e.effective_step_key) filter (where e.production_overhead_scope='PASSIVE')::integer as production_overhead_passive_step_count,
            count(e.effective_step_key) filter (where e.production_overhead_scope='EXCLUDE_OTHER_POOL')::integer as production_overhead_excluded_step_count
        from recipients r
        left join lateral costing.fn_effective_product_process_steps(r.product_id::integer,p_valuation_date) e on true
        group by r.product_id
    ), enriched as materialized (
        select
            r.product_id,
            r.product_name,
            r.product_base_uom,
            r.recipient_sku_count,
            c.id as category_id,
            c.category_name,
            sc.id as sub_category_id,
            sc.subcategory_name,
            pg.id as product_group_id,
            pg.group_name as product_group_name,
            r.monthly_product_base_qty,
            r.monthly_driver_status,
            r.actual_source_sku_count,
            r.assumption_source_sku_count,
            r.default_source_sku_count,
            b.batch_size_ref_id,
            b.preferred_batch_size,
            b.min_batch_size,
            b.max_batch_size,
            b.effective_from as batch_size_effective_from,
            case when b.preferred_batch_size>0 and r.monthly_product_base_qty>0
                 then r.monthly_product_base_qty/b.preferred_batch_size end as raw_batch_requirement,
            case when b.preferred_batch_size>0 and r.monthly_product_base_qty>0
                 then ceil(r.monthly_product_base_qty/b.preferred_batch_size)::bigint end as standard_batch_count,
            rc.route_family_id,
            rf.family_code as route_family_code,
            rf.family_name as route_family_name,
            rc.family_route_id,
            rc.product_route_id,
            rc.route_validation->>'route_source' as effective_route_source,
            coalesce((rc.route_validation->>'valid')::boolean,false) as route_valid,
            coalesce(s.effective_step_count,0) as effective_step_count,
            coalesce(s.direct_labour_include_step_count,0) as direct_labour_include_step_count,
            coalesce(s.direct_labour_supervision_step_count,0) as direct_labour_supervision_step_count,
            coalesce(s.direct_labour_excluded_step_count,0) as direct_labour_excluded_step_count,
            coalesce(s.production_overhead_include_step_count,0) as production_overhead_include_step_count,
            coalesce(s.production_overhead_passive_step_count,0) as production_overhead_passive_step_count,
            coalesce(s.production_overhead_excluded_step_count,0) as production_overhead_excluded_step_count,
            case
                when r.monthly_product_base_qty is null or r.monthly_product_base_qty<=0 then 'BLOCKED_NO_GOVERNED_MONTHLY_PRODUCT_QUANTITY'
                when r.monthly_driver_status='BLOCKED' then 'BLOCKED_MONTHLY_QUANTITY_DRIVER'
                when b.batch_size_ref_id is null or b.preferred_batch_size is null or b.preferred_batch_size<=0 then 'BLOCKED_NO_EFFECTIVE_PREFERRED_BATCH_SIZE'
                when coalesce((rc.route_validation->>'valid')::boolean,false)=false then 'BLOCKED_NO_VALID_EFFECTIVE_ROUTE'
                when coalesce(s.effective_step_count,0)=0 then 'BLOCKED_NO_EFFECTIVE_ROUTE_STEPS'
                when r.monthly_driver_status='REVIEW_REQUIRED' then 'REVIEW_REQUIRED_MONTHLY_QUANTITY_DRIVER'
                else 'READY'
            end as foundation_status,
            case
                when r.monthly_product_base_qty is null or r.monthly_product_base_qty<=0 then 'A positive governed monthly Product quantity is required.'
                when r.monthly_driver_status='BLOCKED' then 'The exact-run monthly quantity driver is blocked.'
                when b.batch_size_ref_id is null or b.preferred_batch_size is null or b.preferred_batch_size<=0 then 'An effective positive preferred batch size is mandatory.'
                when coalesce((rc.route_validation->>'valid')::boolean,false)=false then 'A valid effective Product manufacturing route is mandatory.'
                when coalesce(s.effective_step_count,0)=0 then 'The effective route contains no usable steps.'
                when r.monthly_driver_status='REVIEW_REQUIRED' then 'The foundation is calculable but its monthly quantity source requires review.'
                else 'Shared standard batch-and-route foundation is ready for separate Direct Labour and Production Overhead factor lenses.'
            end as foundation_note
        from recipients r
        join public.products p on p.id=r.product_id
        join public.sub_groups sg on sg.id=p.sub_group_id
        join public.product_groups pg on pg.id=sg.product_group_id
        join public.sub_categories sc on sc.id=pg.sub_category_id
        join public.categories c on c.id=sc.category_id
        left join batch_ref b on b.product_id=r.product_id
        left join route_context rc on rc.product_id=r.product_id
        left join costing.production_route_family rf on rf.id=rc.route_family_id
        left join step_context s on s.product_id=r.product_id
    ), filtered as materialized (
        select * from enriched e
        where (v_foundation_status is null or e.foundation_status=v_foundation_status)
          and (v_quantity_status is null or upper(coalesce(e.monthly_driver_status,''))=v_quantity_status)
          and (p_route_family_id is null or e.route_family_id=p_route_family_id)
          and (p_product_group_id is null or e.product_group_id=p_product_group_id)
          and (v_dl_scope_filter is null
               or (v_dl_scope_filter='HAS_DL' and (e.direct_labour_include_step_count+e.direct_labour_supervision_step_count)>0)
               or (v_dl_scope_filter='NO_DL' and (e.direct_labour_include_step_count+e.direct_labour_supervision_step_count)=0))
          and (v_poh_scope_filter is null
               or (v_poh_scope_filter='HAS_POH' and (e.production_overhead_include_step_count+e.production_overhead_passive_step_count)>0)
               or (v_poh_scope_filter='NO_POH' and (e.production_overhead_include_step_count+e.production_overhead_passive_step_count)=0))
          and (nullif(btrim(p_search),'') is null
               or e.product_name ilike '%'||btrim(p_search)||'%'
               or e.product_group_name ilike '%'||btrim(p_search)||'%'
               or e.route_family_name ilike '%'||btrim(p_search)||'%'
               or e.product_id::text=btrim(p_search))
    ), page as materialized (
        select * from filtered
        order by category_name,subcategory_name,product_group_name,product_name,product_id
        limit v_limit offset v_offset
    )
    select jsonb_build_object(
        'preview_only',true,
        'records_created',0,
        'monetary_allocation_created',false,
        'stage03_cutover_status','NOT_AUTHORISED_BY_THIS_GATE',
        'period_start',v_period_start,
        'valuation_date',p_valuation_date,
        'refresh_run_id',p_refresh_run_id,
        'total_count',(select count(*) from filtered),
        'limit',v_limit,
        'offset',v_offset,
        'summary',jsonb_build_object(
            'recipient_product_count',(select count(*) from enriched),
            'filtered_product_count',(select count(*) from filtered),
            'ready_count',(select count(*) from enriched where foundation_status='READY'),
            'review_required_count',(select count(*) from enriched where foundation_status like 'REVIEW_REQUIRED%'),
            'blocked_count',(select count(*) from enriched where foundation_status like 'BLOCKED%'),
            'total_standard_batch_count',(select coalesce(sum(standard_batch_count),0) from enriched where foundation_status in ('READY','REVIEW_REQUIRED_MONTHLY_QUANTITY_DRIVER')),
            'dl_include_step_count',(select coalesce(sum(direct_labour_include_step_count),0) from enriched),
            'dl_supervision_step_count',(select coalesce(sum(direct_labour_supervision_step_count),0) from enriched),
            'dl_excluded_step_count',(select coalesce(sum(direct_labour_excluded_step_count),0) from enriched),
            'poh_include_step_count',(select coalesce(sum(production_overhead_include_step_count),0) from enriched),
            'poh_passive_step_count',(select coalesce(sum(production_overhead_passive_step_count),0) from enriched),
            'poh_excluded_step_count',(select coalesce(sum(production_overhead_excluded_step_count),0) from enriched)
        ),
        'status_counts',coalesce((select jsonb_object_agg(foundation_status,cnt order by foundation_status) from (select foundation_status,count(*) cnt from enriched group by foundation_status) s),'{}'::jsonb),
        'quantity_driver_status_counts',coalesce((select jsonb_object_agg(monthly_driver_status,cnt order by monthly_driver_status) from (select monthly_driver_status,count(*) cnt from enriched group by monthly_driver_status) q),'{}'::jsonb),
        'rows',coalesce((select jsonb_agg(to_jsonb(page) order by category_name,subcategory_name,product_group_name,product_name,product_id) from page),'[]'::jsonb)
    ) into v_result;

    return v_result;
end;
$function$;

-- public.rpc_get_production_route_pipeline_status(p_period_start date, p_valuation_date date, p_refresh_run_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=99566d8db9fea676ad51d793b0b84732
CREATE OR REPLACE FUNCTION public.rpc_get_production_route_pipeline_status(p_period_start date, p_valuation_date date, p_refresh_run_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
begin
  perform public.require_permission('module:production-route-manager',false);
  return costing.fn_production_route_pipeline_status(p_period_start,p_valuation_date,p_refresh_run_id);
end;
$function$;

-- public.rpc_get_regional_marketing_evidence_review_queue(p_refresh_run_id bigint, p_region_code text, p_sku_ids bigint[]); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=c10fa5f579e073962f314c9513003a09
CREATE OR REPLACE FUNCTION public.rpc_get_regional_marketing_evidence_review_queue(p_refresh_run_id bigint, p_region_code text, p_sku_ids bigint[])
 RETURNS TABLE(period_start date, valuation_date date, refresh_run_id bigint, regional_marketing_snapshot_id bigint, regional_basis_snapshot_id bigint, sku_id bigint, product_id bigint, product_name text, region_code text, regional_basis_source text, resolved_regional_units numeric, resolved_regional_base_qty numeric, regional_assumption_id bigint, regional_default_policy_id bigint, regional_default_scenario text, marketing_value_source text, resolved_product_region_marketing_sales_value numeric, marketing_expense_cost_per_sku_region numeric, raw_status text, effective_status text, is_acceptance_eligible boolean, acceptance_id bigint, evidence_fingerprint text, is_accepted boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  if p_refresh_run_id is null or p_region_code is null or btrim(p_region_code) = '' then
    raise exception 'Refresh run and region are required';
  end if;
  if p_sku_ids is null or cardinality(p_sku_ids) < 1 or cardinality(p_sku_ids) > 200 then
    raise exception 'SKU list must contain 1 to 200 ids';
  end if;
  perform public.require_permission('module:costing-control-center', false);
  return query
  select
    q.period_start,
    q.valuation_date,
    q.refresh_run_id,
    q.regional_marketing_snapshot_id,
    q.regional_basis_snapshot_id,
    q.sku_id,
    q.product_id,
    q.product_name,
    q.region_code,
    q.regional_basis_source,
    q.resolved_regional_units,
    q.resolved_regional_base_qty,
    q.regional_assumption_id,
    q.regional_default_policy_id,
    q.regional_default_scenario,
    q.marketing_value_source,
    q.resolved_product_region_marketing_sales_value,
    q.marketing_expense_cost_per_sku_region,
    q.raw_status,
    q.effective_status,
    q.is_acceptance_eligible,
    q.acceptance_id,
    q.evidence_fingerprint,
    q.is_accepted
  from costing.v_regional_marketing_evidence_review_queue q
  where q.refresh_run_id = p_refresh_run_id
    and q.region_code = upper(btrim(p_region_code))
    and q.sku_id = any (p_sku_ids);
end;
$function$;

-- public.rpc_get_route_family_foundation_review(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_as_of_date date, p_lookback_months integer, p_group_evidence_class text, p_product_group_id integer, p_search text, p_limit integer, p_offset integer); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=cbe121b2b95db95439601097d7d2b5e7
CREATE OR REPLACE FUNCTION public.rpc_get_route_family_foundation_review(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_as_of_date date DEFAULT CURRENT_DATE, p_lookback_months integer DEFAULT NULL::integer, p_group_evidence_class text DEFAULT NULL::text, p_product_group_id integer DEFAULT NULL::integer, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
    v_period_start date := date_trunc('month',p_period_start)::date;
    v_as_of_date date := coalesce(p_as_of_date,current_date);
    v_limit integer := greatest(1,least(coalesce(p_limit,25),100));
    v_offset integer := greatest(coalesce(p_offset,0),0);
    v_group_evidence_class text := nullif(upper(btrim(p_group_evidence_class)),'');
    v_run costing.costing_refresh_run%rowtype;
    v_policy costing.production_route_candidate_policy%rowtype;
    v_lookback integer;
    v_result jsonb;
begin
    perform public.require_permission('module:production-route-manager',false);

    if p_period_start is null or p_valuation_date is null or p_refresh_run_id is null then
        raise exception 'period_start, valuation_date and refresh_run_id are required';
    end if;

    if v_group_evidence_class is not null
       and v_group_evidence_class not in (
         'ALL_PRODUCTS_SUFFICIENT',
         'MIXED_WITH_SUFFICIENT',
         'LIMITED_ONLY',
         'LIMITED_AND_NONE',
         'NO_EVIDENCE_ALL'
       ) then
        raise exception 'Invalid group evidence class %',p_group_evidence_class;
    end if;

    select * into v_run
    from costing.costing_refresh_run r
    where r.id=p_refresh_run_id;

    if not found then
        raise exception 'Costing refresh run % not found',p_refresh_run_id;
    end if;

    if v_run.period_start is distinct from v_period_start
       or v_run.valuation_date is distinct from p_valuation_date
       or v_run.valuation_context_source is distinct from 'CAPTURED_AT_REQUEST' then
        raise exception 'Route-family foundation review context does not match refresh run %',p_refresh_run_id;
    end if;

    select * into v_policy
    from costing.fn_resolve_production_route_candidate_policy(v_as_of_date);

    v_lookback := least(
        coalesce(p_lookback_months,v_policy.default_lookback_months),
        v_policy.maximum_lookback_months
    );

    with recipients as materialized (
        select distinct w.product_id
        from costing.product_direct_labour_workload_snapshot w
        where w.refresh_run_id=p_refresh_run_id
          and w.period_start=v_period_start
          and w.valuation_date=p_valuation_date
    ), readiness as materialized (
        select r.*
        from costing.fn_product_process_route_readiness(v_as_of_date) r
        join recipients x on x.product_id=r.product_id
    ), ready_group_evidence as materialized (
        select r.product_group_id,
               count(*)::integer as ready_products_same_group
        from readiness r
        where r.readiness_status='READY'
        group by r.product_group_id
    ), target_products as materialized (
        select r.product_id,
               r.product_name,
               r.category_id,
               r.category_name,
               r.sub_category_id,
               r.subcategory_name,
               r.product_group_id,
               r.product_group_name,
               r.readiness_status
        from readiness r
        left join ready_group_evidence ge on ge.product_group_id=r.product_group_id
        where r.readiness_status='BLOCKED_NO_APPROVED_ROUTE_FAMILY_MAPPING'
          and coalesce(ge.ready_products_same_group,0)=0
    ), product_evidence as materialized (
        select t.*,
               coalesce((e.ev->'summary'->>'eligible_batches')::integer,0) as eligible_batches,
               coalesce(e.ev->'summary'->>'candidate_status','NO_ELIGIBLE_HISTORY') as candidate_status,
               case
                 when coalesce((e.ev->'summary'->>'eligible_batches')::integer,0)>=v_policy.min_eligible_batches
                      and coalesce(e.ev->'summary'->>'candidate_status','')='REVIEWABLE_CANDIDATE'
                   then 'HISTORICAL_EVIDENCE_SUFFICIENT'
                 when coalesce((e.ev->'summary'->>'eligible_batches')::integer,0)>0
                   then 'HISTORICAL_EVIDENCE_LIMITED'
                 else 'NO_ELIGIBLE_HISTORICAL_EVIDENCE'
               end as evidence_class
        from target_products t
        cross join lateral (
            select costing.fn_preview_product_process_route_evidence(
                t.product_id::bigint,v_as_of_date,v_lookback
            ) as ev
        ) e
    ), grouped as materialized (
        select
            p.category_id,
            max(p.category_name) as category_name,
            p.sub_category_id,
            max(p.subcategory_name) as subcategory_name,
            p.product_group_id,
            max(p.product_group_name) as product_group_name,
            count(*)::integer as product_count,
            count(*) filter(where p.evidence_class='HISTORICAL_EVIDENCE_SUFFICIENT')::integer as sufficient_products,
            count(*) filter(where p.evidence_class='HISTORICAL_EVIDENCE_LIMITED')::integer as limited_products,
            count(*) filter(where p.evidence_class='NO_ELIGIBLE_HISTORICAL_EVIDENCE')::integer as no_evidence_products,
            coalesce(sum(p.eligible_batches),0)::integer as total_eligible_batches,
            round(avg(p.eligible_batches)::numeric,2) as avg_eligible_batches,
            max(p.eligible_batches)::integer as max_eligible_batches,
            case
              when count(*) filter(where p.evidence_class='HISTORICAL_EVIDENCE_SUFFICIENT')=count(*)
                then 'ALL_PRODUCTS_SUFFICIENT'
              when count(*) filter(where p.evidence_class='HISTORICAL_EVIDENCE_SUFFICIENT')>0
                then 'MIXED_WITH_SUFFICIENT'
              when count(*) filter(where p.evidence_class='HISTORICAL_EVIDENCE_LIMITED')>0
                   and count(*) filter(where p.evidence_class='NO_ELIGIBLE_HISTORICAL_EVIDENCE')>0
                then 'LIMITED_AND_NONE'
              when count(*) filter(where p.evidence_class='HISTORICAL_EVIDENCE_LIMITED')>0
                then 'LIMITED_ONLY'
              else 'NO_EVIDENCE_ALL'
            end as group_evidence_class,
            coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'product_id',p.product_id,
                  'product_name',p.product_name,
                  'evidence_class',p.evidence_class,
                  'eligible_batches',p.eligible_batches,
                  'candidate_status',p.candidate_status
                )
                order by
                  case p.evidence_class
                    when 'HISTORICAL_EVIDENCE_SUFFICIENT' then 1
                    when 'HISTORICAL_EVIDENCE_LIMITED' then 2
                    else 3
                  end,
                  p.eligible_batches desc,
                  p.product_name,
                  p.product_id
              ),'[]'::jsonb
            ) as products
        from product_evidence p
        group by p.category_id,p.sub_category_id,p.product_group_id
    ), filtered as materialized (
        select g.*
        from grouped g
        where (v_group_evidence_class is null or g.group_evidence_class=v_group_evidence_class)
          and (p_product_group_id is null or g.product_group_id=p_product_group_id)
          and (
             nullif(btrim(p_search),'') is null
             or g.category_name ilike '%'||btrim(p_search)||'%'
             or g.subcategory_name ilike '%'||btrim(p_search)||'%'
             or g.product_group_name ilike '%'||btrim(p_search)||'%'
             or g.product_group_id::text=btrim(p_search)
             or exists (
                 select 1
                 from product_evidence pe
                 where pe.product_group_id=g.product_group_id
                   and (pe.product_name ilike '%'||btrim(p_search)||'%' or pe.product_id::text=btrim(p_search))
             )
          )
    ), page_groups as materialized (
        select g.*
        from filtered g
        order by
          case g.group_evidence_class
            when 'ALL_PRODUCTS_SUFFICIENT' then 1
            when 'MIXED_WITH_SUFFICIENT' then 2
            when 'LIMITED_ONLY' then 3
            when 'LIMITED_AND_NONE' then 4
            else 5
          end,
          g.total_eligible_batches desc,
          g.product_count desc,
          g.category_name,g.subcategory_name,g.product_group_name,g.product_group_id
        limit v_limit offset v_offset
    ), page_enriched as (
        select pg.*,
               fp.preview->'summary' as foundation_summary,
               fp.preview->'family_steps' as family_steps,
               fp.preview->'policy' as historical_policy,
               coalesce(fp.preview->>'approvable','false')::boolean as approvable,
               fp.preview->>'approval_note' as approval_note
        from page_groups pg
        cross join lateral (
            select costing.fn_preview_route_family_candidate(
                null,
                array[pg.product_group_id],
                v_as_of_date,
                v_lookback
            ) as preview
        ) fp
    ), class_summary as (
        select group_evidence_class,
               count(*)::integer as group_count,
               sum(product_count)::integer as product_count
        from grouped
        group by group_evidence_class
    )
    select jsonb_build_object(
        'period_start',v_period_start,
        'valuation_date',p_valuation_date,
        'refresh_run_id',p_refresh_run_id,
        'as_of_date',v_as_of_date,
        'lookback_months',v_lookback,
        'policy',jsonb_build_object(
            'policy_code',v_policy.policy_code,
            'version_no',v_policy.version_no,
            'min_eligible_batches',v_policy.min_eligible_batches,
            'core_threshold',v_policy.core_threshold,
            'common_threshold',v_policy.common_threshold,
            'occasional_threshold',v_policy.occasional_threshold
        ),
        'target_product_count',(select count(*) from product_evidence),
        'target_product_group_count',(select count(*) from grouped),
        'filtered_group_count',(select count(*) from filtered),
        'limit',v_limit,
        'offset',v_offset,
        'class_summary',coalesce((select jsonb_agg(to_jsonb(s) order by s.group_evidence_class) from class_summary s),'[]'::jsonb),
        'groups',coalesce((
            select jsonb_agg(to_jsonb(p) order by
              case p.group_evidence_class
                when 'ALL_PRODUCTS_SUFFICIENT' then 1
                when 'MIXED_WITH_SUFFICIENT' then 2
                when 'LIMITED_ONLY' then 3
                when 'LIMITED_AND_NONE' then 4
                else 5
              end,
              p.total_eligible_batches desc,
              p.product_count desc,
              p.category_name,p.subcategory_name,p.product_group_name,p.product_group_id
            )
            from page_enriched p
        ),'[]'::jsonb),
        'approvable',false,
        'approval_note','Foundation evidence is review-only. It never creates a Route Family, mapping or approved route.'
    ) into v_result;

    return v_result;
end;
$function$;

-- public.rpc_get_route_family_mapping_review_candidates(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_as_of_date date, p_candidate_class text, p_product_group_id integer, p_search text, p_limit integer, p_offset integer); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=fe599b1f7fed7585101d48b6f0310788
CREATE OR REPLACE FUNCTION public.rpc_get_route_family_mapping_review_candidates(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_as_of_date date DEFAULT CURRENT_DATE, p_candidate_class text DEFAULT NULL::text, p_product_group_id integer DEFAULT NULL::integer, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
    v_period_start date := date_trunc('month', p_period_start)::date;
    v_as_of_date date := coalesce(p_as_of_date, current_date);
    v_limit integer := greatest(1, least(coalesce(p_limit,100),500));
    v_offset integer := greatest(coalesce(p_offset,0),0);
    v_candidate_class text := nullif(upper(btrim(p_candidate_class)),'');
    v_run costing.costing_refresh_run%rowtype;
    v_result jsonb;
begin
    perform public.require_permission('module:production-route-manager', false);
    if p_period_start is null or p_valuation_date is null or p_refresh_run_id is null then
        raise exception 'period_start, valuation_date and refresh_run_id are required';
    end if;
    if v_candidate_class is not null
       and v_candidate_class not in ('SAME_GROUP_SINGLE_FAMILY_EVIDENCE','NO_READY_SAME_GROUP_EVIDENCE','AMBIGUOUS_SAME_GROUP_FAMILY_EVIDENCE') then
        raise exception 'Invalid candidate class %', p_candidate_class;
    end if;
    select * into v_run from costing.costing_refresh_run r where r.id=p_refresh_run_id;
    if not found then raise exception 'Costing refresh run % not found', p_refresh_run_id; end if;
    if v_run.period_start is distinct from v_period_start
       or v_run.valuation_date is distinct from p_valuation_date
       or v_run.valuation_context_source is distinct from 'CAPTURED_AT_REQUEST' then
        raise exception 'Route-family mapping review context does not match refresh run %', p_refresh_run_id;
    end if;

    with recipients as materialized (
        select distinct w.product_id
        from costing.product_direct_labour_workload_snapshot w
        where w.refresh_run_id=p_refresh_run_id
          and w.period_start=v_period_start
          and w.valuation_date=p_valuation_date
    ), readiness as materialized (
        select r.*
        from costing.fn_product_process_route_readiness(v_as_of_date) r
        join recipients x on x.product_id=r.product_id
    ), ready_group_evidence as materialized (
        select r.product_group_id,
               count(*)::integer ready_products_same_group,
               count(distinct r.route_family_id)::integer distinct_ready_route_families_same_group,
               array_agg(distinct r.route_family_id order by r.route_family_id) filter(where r.route_family_id is not null) ready_route_family_ids,
               min(r.route_family_id) filter(where r.route_family_id is not null) sole_ready_route_family_id
        from readiness r where r.readiness_status='READY' group by r.product_group_id
    ), candidate_rows as materialized (
        select r.product_id,r.product_name,r.category_id,r.category_name,r.sub_category_id,r.subcategory_name,
               r.product_group_id,r.product_group_name,r.readiness_status,r.validation,
               coalesce(e.ready_products_same_group,0) ready_products_same_group,
               coalesce(e.distinct_ready_route_families_same_group,0) distinct_ready_route_families_same_group,
               coalesce(e.ready_route_family_ids,'{}'::bigint[]) ready_route_family_ids,
               case when coalesce(e.distinct_ready_route_families_same_group,0)=1 then e.sole_ready_route_family_id end candidate_route_family_id,
               case when coalesce(e.distinct_ready_route_families_same_group,0)=1 then 'SAME_GROUP_SINGLE_FAMILY_EVIDENCE'
                    when coalesce(e.distinct_ready_route_families_same_group,0)=0 then 'NO_READY_SAME_GROUP_EVIDENCE'
                    else 'AMBIGUOUS_SAME_GROUP_FAMILY_EVIDENCE' end candidate_class
        from readiness r left join ready_group_evidence e on e.product_group_id=r.product_group_id
        where r.readiness_status='BLOCKED_NO_APPROVED_ROUTE_FAMILY_MAPPING'
    ), enriched as materialized (
        select c.*,f.family_code candidate_route_family_code,f.family_name candidate_route_family_name,f.status candidate_route_family_status,
               exists(select 1 from costing.production_route_family_product_group_map gm
                      where gm.product_group_id=c.product_group_id and gm.archived_at is null
                        and gm.status in ('DRAFT','IN_REVIEW')
                        and (gm.effective_to is null or gm.effective_to>=v_as_of_date)) has_pending_group_mapping,
               exists(select 1 from public.products p
                      join costing.production_route_family_product_subgroup_map sm on sm.product_subgroup_id=p.sub_group_id
                      where p.id=c.product_id and sm.archived_at is null
                        and sm.status in ('DRAFT','IN_REVIEW')
                        and (sm.effective_to is null or sm.effective_to>=v_as_of_date)) has_pending_subgroup_mapping,
               exists(select 1 from costing.production_route_family_product_map pm
                      where pm.product_id=c.product_id and pm.archived_at is null
                        and pm.status in ('DRAFT','IN_REVIEW')
                        and (pm.effective_to is null or pm.effective_to>=v_as_of_date)) has_pending_product_assignment
        from candidate_rows c
        left join costing.production_route_family f on f.id=c.candidate_route_family_id and f.archived_at is null
    ), filtered as materialized (
        select * from enriched e
        where (v_candidate_class is null or e.candidate_class=v_candidate_class)
          and (p_product_group_id is null or e.product_group_id=p_product_group_id)
          and (nullif(btrim(p_search),'') is null
               or e.product_name ilike '%'||btrim(p_search)||'%'
               or e.product_group_name ilike '%'||btrim(p_search)||'%'
               or e.category_name ilike '%'||btrim(p_search)||'%'
               or e.subcategory_name ilike '%'||btrim(p_search)||'%'
               or coalesce(e.candidate_route_family_name,'') ilike '%'||btrim(p_search)||'%'
               or coalesce(e.candidate_route_family_code,'') ilike '%'||btrim(p_search)||'%'
               or e.product_id::text=btrim(p_search))
    ), page as (
        select * from filtered
        order by case candidate_class when 'SAME_GROUP_SINGLE_FAMILY_EVIDENCE' then 1 when 'AMBIGUOUS_SAME_GROUP_FAMILY_EVIDENCE' then 2 else 3 end,
                 category_name,subcategory_name,product_group_name,product_name,product_id
        limit v_limit offset v_offset
    ), class_summary as (
        select candidate_class,count(*)::integer product_count,count(distinct product_group_id)::integer product_group_count
        from enriched group by candidate_class
    )
    select jsonb_build_object(
      'period_start',v_period_start,'valuation_date',p_valuation_date,'refresh_run_id',p_refresh_run_id,'as_of_date',v_as_of_date,
      'total_blocked_product_count',(select count(*) from enriched),'filtered_count',(select count(*) from filtered),
      'limit',v_limit,'offset',v_offset,
      'class_summary',coalesce((select jsonb_agg(to_jsonb(s) order by s.candidate_class) from class_summary s),'[]'::jsonb),
      'rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.category_name,p.subcategory_name,p.product_group_name,p.product_name,p.product_id) from page p),'[]'::jsonb)
    ) into v_result;
    return v_result;
end;
$function$;

-- public.rpc_get_route_family_onboarding_status(p_route_family_id bigint, p_period_start date, p_valuation_date date, p_refresh_run_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=2ad622b833ea5cc5b8bd835fd3de0a88
CREATE OR REPLACE FUNCTION public.rpc_get_route_family_onboarding_status(p_route_family_id bigint, p_period_start date DEFAULT NULL::date, p_valuation_date date DEFAULT NULL::date, p_refresh_run_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
begin
  perform public.require_permission('module:production-route-manager',false);
  return costing.fn_route_family_onboarding_status(p_route_family_id,p_period_start,p_valuation_date,p_refresh_run_id);
end$function$;

-- public.rpc_get_route_workload_management_explain(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_product_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=89a85045ce51396d34e8531c46f530a8
CREATE OR REPLACE FUNCTION public.rpc_get_route_workload_management_explain(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_product_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
  v_base jsonb;
  v_component jsonb;
  v_component_active boolean;
  v_model_code text;
  v_mfg_pool numeric;
  v_pack_pool numeric;
  v_total_pool numeric;
  v_mfg_product_allocation numeric;
  v_pack_product_allocation numeric;
  v_combined_product_allocation numeric;
  v_expected_package_units numeric;
  v_company_expected_package_units numeric;
  v_mfg_component_snapshot_id bigint;
  v_pack_component_snapshot_id bigint;
begin
  perform public.require_permission('module:production-route-manager', false);

  v_base := public.rpc_get_route_workload_management_explain_core(
    p_period_start,p_valuation_date,p_refresh_run_id,p_product_id
  );

  select exists(
    select 1
    from costing.sku_direct_labour_allocation_snapshot s
    where s.refresh_run_id=p_refresh_run_id
      and s.product_id=p_product_id
      and s.direct_labour_component_model_code is not null
  ) into v_component_active;

  if not v_component_active then
    v_component := jsonb_build_object(
      'component_model_active',false,
      'model_code','LEGACY_UNIFIED_ROUTE_ATTENDANCE',
      'historical_exact_run',true,
      'management_note','This exact run predates the Manufacturing Labour + Packing Labour component model. The frozen Direct Labour evidence remains the historical unified route-attendance allocation and is not rewritten.'
    );
  else
    select max(s.direct_labour_component_model_code),
           max(s.direct_labour_pool_amount),
           max(s.manufacturing_direct_labour_pool_amount),
           max(s.packing_labour_pool_amount),
           max(s.product_direct_labour_allocation)
      into v_model_code,v_total_pool,v_mfg_pool,v_pack_pool,v_combined_product_allocation
    from costing.sku_direct_labour_allocation_snapshot s
    where s.refresh_run_id=p_refresh_run_id
      and s.product_id=p_product_id;

    select pw.product_direct_labour_allocation,
           pw.manufacturing_labour_component_pool_snapshot_id
      into v_mfg_product_allocation,v_mfg_component_snapshot_id
    from costing.product_direct_labour_workload_snapshot pw
    where pw.refresh_run_id=p_refresh_run_id
      and pw.product_id=p_product_id
    order by pw.id desc
    limit 1;

    select coalesce(sum(pk.packing_labour_allocation),0),
           coalesce(sum(pk.expected_package_units),0),
           max(pk.company_expected_package_units),
           max(pk.packing_labour_component_pool_snapshot_id)
      into v_pack_product_allocation,v_expected_package_units,
           v_company_expected_package_units,v_pack_component_snapshot_id
    from costing.sku_packing_labour_workload_snapshot pk
    where pk.refresh_run_id=p_refresh_run_id
      and pk.product_id=p_product_id;

    v_component := jsonb_build_object(
      'component_model_active',true,
      'model_code',v_model_code,
      'historical_exact_run',true,
      'combined_direct_labour_pool',v_total_pool,
      'manufacturing_labour',jsonb_build_object(
        'pool_amount',v_mfg_pool,
        'component_pool_snapshot_id',v_mfg_component_snapshot_id,
        'driver','ROUNDED_STANDARD_BATCHES × ROUTE_ATTENDANCE_INTENSITY',
        'product_allocation',v_mfg_product_allocation,
        'workload',(v_base#>'{direct_labour,workload}'),
        'steps',(v_base#>'{direct_labour,steps}'),
        'reconciliation',(v_base#>'{direct_labour,reconciliation}')
      ),
      'packing_labour',jsonb_build_object(
        'pool_amount',v_pack_pool,
        'component_pool_snapshot_id',v_pack_component_snapshot_id,
        'driver','FROZEN_MONTHLY_ALLOCATION_UNITS',
        'product_expected_package_units',v_expected_package_units,
        'company_expected_package_units',v_company_expected_package_units,
        'product_allocation',v_pack_product_allocation,
        'skus',coalesce((
          select jsonb_agg(jsonb_build_object(
            'sku_id',pk.sku_id,
            'pack_size',pk.pack_size,
            'pack_uom',pk.pack_uom,
            'expected_package_units',pk.expected_package_units,
            'package_workload_share',pk.package_workload_share,
            'allocation_status',pk.workload_status,
            'allocation_reason_code',pk.workload_reason_code,
            'packing_labour_allocation',pk.packing_labour_allocation,
            'packing_labour_cost_per_sku_unit',pk.packing_labour_cost_per_sku_unit,
            'source_method',pk.source_method
          ) order by pk.sku_id)
          from costing.sku_packing_labour_workload_snapshot pk
          where pk.refresh_run_id=p_refresh_run_id and pk.product_id=p_product_id
        ),'[]'::jsonb)
      ),
      'combined',jsonb_build_object(
        'product_allocation',v_combined_product_allocation,
        'expected_product_allocation',coalesce(v_mfg_product_allocation,0)+coalesce(v_pack_product_allocation,0),
        'product_allocation_delta',coalesce(v_combined_product_allocation,0)-(coalesce(v_mfg_product_allocation,0)+coalesce(v_pack_product_allocation,0)),
        'pool_component_sum',coalesce(v_mfg_pool,0)+coalesce(v_pack_pool,0),
        'pool_reconciliation_delta',coalesce(v_total_pool,0)-(coalesce(v_mfg_pool,0)+coalesce(v_pack_pool,0)),
        'skus',coalesce((
          select jsonb_agg(jsonb_build_object(
            'sku_id',s.sku_id,
            'pack_size',s.pack_size,
            'pack_uom',s.pack_uom,
            'allocation_status',s.direct_labour_allocation_status,
            'allocation_reason_code',s.allocation_reason_code,
            'manufacturing_labour_allocation',s.manufacturing_direct_labour_allocation,
            'packing_labour_allocation',s.packing_labour_allocation,
            'manufacturing_labour_cost_per_sku',s.manufacturing_direct_labour_cost_per_sku,
            'packing_labour_cost_per_sku',s.packing_labour_cost_per_sku,
            'combined_direct_labour_cost_per_sku',s.direct_labour_cost_per_sku
          ) order by s.sku_id)
          from costing.sku_direct_labour_allocation_snapshot s
          where s.refresh_run_id=p_refresh_run_id and s.product_id=p_product_id
        ),'[]'::jsonb)
      ),
      'management_note','Direct Labour is the sum of two frozen exact-run components: Manufacturing Labour allocated by route-attendance workload and Packing Labour allocated by frozen expected package units. The normal Cost Sheet may continue to present one combined Direct Labour line.'
    );
  end if;

  return jsonb_set(
    v_base,
    '{direct_labour,component_model}',
    v_component,
    true
  );
end;
$function$;

-- public.rpc_get_route_workload_management_explain_core(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_product_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=3ceafef4104a79997aa1085c9b825a43
CREATE OR REPLACE FUNCTION public.rpc_get_route_workload_management_explain_core(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_product_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
declare
    v_period_start date;
    v_run costing.costing_refresh_run%rowtype;
    v_product_name text;
    v_result jsonb;
begin
    perform public.require_permission('module:production-route-manager', false);

    if p_period_start is null or p_valuation_date is null or p_refresh_run_id is null or p_product_id is null then
        raise exception 'period_start, valuation_date, refresh_run_id and product_id are required';
    end if;

    v_period_start := date_trunc('month', p_period_start)::date;

    select * into v_run
    from costing.costing_refresh_run r
    where r.id = p_refresh_run_id;

    if not found then
        raise exception 'Costing refresh run % not found', p_refresh_run_id;
    end if;

    if v_run.period_start is distinct from v_period_start
       or v_run.valuation_date is distinct from p_valuation_date
       or v_run.valuation_context_source is distinct from 'CAPTURED_AT_REQUEST' then
        raise exception 'Explain context does not match refresh run %', p_refresh_run_id;
    end if;

    select coalesce(max(d.product_name), max(p.product_name))
      into v_product_name
    from costing.product_direct_labour_workload_snapshot d
    full join costing.product_production_overhead_workload_snapshot p
      on p.period_start=d.period_start
     and p.valuation_date=d.valuation_date
     and p.refresh_run_id=d.refresh_run_id
     and p.product_id=d.product_id
    where coalesce(d.period_start,p.period_start)=v_period_start
      and coalesce(d.valuation_date,p.valuation_date)=p_valuation_date
      and coalesce(d.refresh_run_id,p.refresh_run_id)=p_refresh_run_id
      and coalesce(d.product_id,p.product_id)=p_product_id;

    if v_product_name is null then
        raise exception 'Product % has no frozen DL/POH workload evidence in refresh run %', p_product_id, p_refresh_run_id;
    end if;

    with
    dlw as materialized (
        select *
        from costing.product_direct_labour_workload_snapshot
        where period_start=v_period_start
          and valuation_date=p_valuation_date
          and refresh_run_id=p_refresh_run_id
          and product_id=p_product_id
        order by id desc
        limit 1
    ),
    pohw as materialized (
        select *
        from costing.product_production_overhead_workload_snapshot
        where period_start=v_period_start
          and valuation_date=p_valuation_date
          and refresh_run_id=p_refresh_run_id
          and product_id=p_product_id
        order by id desc
        limit 1
    ),
    dl_steps as materialized (
        select
            s.*,
            a.activity_name,
            cc.cost_centre_code,
            cc.cost_centre_name,
            cc.pool_scope as cost_centre_pool_scope,
            sf.note as scope_factor_note,
            bf.note as attendance_factor_note
        from costing.product_direct_labour_step_snapshot s
        left join public.activities a on a.id=s.activity_id
        left join costing.production_cost_centre cc on cc.id=s.cost_centre_id
        left join costing.direct_labour_scope_factor sf
          on sf.policy_id=s.policy_id and sf.scope_code=s.direct_labour_scope
        left join costing.direct_labour_behaviour_factor bf
          on bf.policy_id=s.policy_id and bf.behaviour_code=s.behaviour_code
        where s.period_start=v_period_start
          and s.valuation_date=p_valuation_date
          and s.refresh_run_id=p_refresh_run_id
          and s.product_id=p_product_id
    ),
    poh_steps as materialized (
        select
            s.*,
            d.activity_id,
            d.activity_name,
            d.cost_centre_id,
            d.cost_centre_code,
            d.cost_centre_name,
            d.cost_centre_pool_scope,
            sf.note as scope_factor_note,
            bf.note as behaviour_factor_note,
            rf.note as resource_factor_note
        from costing.product_production_overhead_step_snapshot s
        left join dl_steps d
          on d.effective_step_key=s.effective_step_key
         and d.sequence_no::numeric=s.sequence_no::numeric
        left join costing.production_overhead_scope_factor sf
          on sf.policy_id=s.policy_id and sf.scope_code=s.production_overhead_scope
        left join costing.production_overhead_behaviour_factor bf
          on bf.policy_id=s.policy_id and bf.behaviour_code=s.behaviour_code
        left join costing.production_overhead_resource_factor rf
          on rf.policy_id=s.policy_id and rf.resource_class_code=s.resource_class_code
        where s.period_start=v_period_start
          and s.valuation_date=p_valuation_date
          and s.refresh_run_id=p_refresh_run_id
          and s.product_id=p_product_id
    ),
    dl_skus as materialized (
        select *
        from costing.sku_direct_labour_allocation_snapshot
        where period_start=v_period_start
          and valuation_date=p_valuation_date
          and refresh_run_id=p_refresh_run_id
          and product_id=p_product_id
        order by sku_id
    ),
    poh_skus as materialized (
        select *
        from costing.sku_production_overhead_allocation_snapshot
        where period_start=v_period_start
          and valuation_date=p_valuation_date
          and refresh_run_id=p_refresh_run_id
          and product_id=p_product_id
        order by sku_id
    ),
    dl_policy as materialized (
        select p.*
        from costing.direct_labour_workload_policy p
        join dlw w on w.policy_id=p.id
    ),
    poh_policy as materialized (
        select p.*
        from costing.production_overhead_workload_policy p
        join pohw w on w.policy_id=p.id
    ),
    dl_recon as (
        select jsonb_build_object(
            'step_factor_sum', coalesce((select sum(step_labour_factor) from dl_steps),0),
            'route_intensity', (select direct_labour_route_intensity from dlw),
            'route_intensity_delta', coalesce((select sum(step_labour_factor) from dl_steps),0)-coalesce((select direct_labour_route_intensity from dlw),0),
            'expected_workload_units', coalesce((select direct_labour_route_intensity from dlw),0)*coalesce((select standard_batch_count from dlw),0),
            'stored_workload_units', (select direct_labour_workload_units from dlw),
            'workload_units_delta', coalesce((select direct_labour_route_intensity from dlw),0)*coalesce((select standard_batch_count from dlw),0)-coalesce((select direct_labour_workload_units from dlw),0),
            'expected_workload_share', case when coalesce((select company_eligible_workload_units from dlw),0)>0 then (select direct_labour_workload_units from dlw)/(select company_eligible_workload_units from dlw) end,
            'stored_workload_share', (select product_workload_share from dlw),
            'expected_product_allocation', case when coalesce((select company_eligible_workload_units from dlw),0)>0 then ((select direct_labour_workload_units from dlw)/(select company_eligible_workload_units from dlw))*(select direct_labour_pool_amount from dlw) end,
            'stored_product_allocation', (select product_direct_labour_allocation from dlw)
        ) as j
    ),
    poh_recon as (
        select jsonb_build_object(
            'step_factor_sum', coalesce((select sum(step_factor) from poh_steps),0),
            'route_factor', (select route_factor from pohw),
            'route_factor_delta', coalesce((select sum(step_factor) from poh_steps),0)-coalesce((select route_factor from pohw),0),
            'expected_workload_units', coalesce((select route_factor from pohw),0)*coalesce((select rounded_batch_count from pohw),0),
            'stored_workload_units', (select workload_units from pohw),
            'workload_units_delta', coalesce((select route_factor from pohw),0)*coalesce((select rounded_batch_count from pohw),0)-coalesce((select workload_units from pohw),0),
            'expected_workload_share', case when coalesce((select company_ready_workload_units from pohw),0)>0 then (select workload_units from pohw)/(select company_ready_workload_units from pohw) end,
            'stored_workload_share', (select max(product_workload_share) from poh_skus),
            'pool_amount', (select max(production_overhead_pool_amount) from poh_skus),
            'expected_product_allocation', case when coalesce((select company_ready_workload_units from pohw),0)>0 then ((select workload_units from pohw)/(select company_ready_workload_units from pohw))*(select max(production_overhead_pool_amount) from poh_skus) end,
            'stored_product_allocation', (select max(product_production_overhead_allocation) from poh_skus)
        ) as j
    )
    select jsonb_build_object(
        'read_only', true,
        'frozen_exact_run', true,
        'records_created', 0,
        'monetary_allocation_created', false,
        'context', jsonb_build_object(
            'period_start', v_period_start,
            'valuation_date', p_valuation_date,
            'refresh_run_id', p_refresh_run_id,
            'valuation_context_source', v_run.valuation_context_source,
            'run_status', v_run.overall_status,
            'product_id', p_product_id,
            'product_name', v_product_name
        ),
        'direct_labour', case when exists(select 1 from dlw) then jsonb_build_object(
            'policy', (select jsonb_build_object(
                'policy_id',id,
                'policy_code',policy_code,
                'policy_version',policy_version,
                'formula_type',formula_type,
                'status',status,
                'effective_from',effective_from,
                'effective_to',effective_to,
                'approval_reference',approval_reference,
                'policy_note',policy_note
            ) from dl_policy),
            'workload', (select jsonb_build_object(
                'workload_status',workload_status,
                'workload_reason_code',workload_reason_code,
                'workload_note',workload_note,
                'route_family_id',route_family_id,
                'family_route_id',family_route_id,
                'product_route_id',product_route_id,
                'effective_route_source',effective_route_source,
                'monthly_product_base_qty',monthly_product_base_qty,
                'monthly_driver_status',monthly_driver_status,
                'standard_batch_count',standard_batch_count,
                'route_intensity',direct_labour_route_intensity,
                'product_workload_units',direct_labour_workload_units,
                'recipient_product_count',recipient_product_count,
                'eligible_product_count',eligible_product_count,
                'blocked_product_count',blocked_product_count,
                'eligible_coverage_ratio',eligible_coverage_ratio,
                'company_eligible_workload_units',company_eligible_workload_units,
                'product_workload_share',product_workload_share,
                'pool_amount',direct_labour_pool_amount,
                'product_allocation',product_direct_labour_allocation,
                'pool_snapshot_id',direct_labour_pool_snapshot_id
            ) from dlw),
            'steps', coalesce((select jsonb_agg(jsonb_build_object(
                'sequence_no',sequence_no,
                'effective_step_key',effective_step_key,
                'source_type',source_type,
                'activity_id',activity_id,
                'activity_name',activity_name,
                'cost_centre_id',cost_centre_id,
                'cost_centre_code',cost_centre_code,
                'cost_centre_name',cost_centre_name,
                'cost_centre_pool_scope',cost_centre_pool_scope,
                'direct_labour_scope',direct_labour_scope,
                'scope_factor',scope_factor,
                'scope_factor_note',scope_factor_note,
                'behaviour_code',behaviour_code,
                'attendance_factor',attendance_factor,
                'attendance_factor_note',attendance_factor_note,
                'resource_class_code',resource_class_code,
                'expected_occurrence_count',expected_occurrence_count,
                'standard_cycle_count',standard_cycle_count,
                'step_factor',step_labour_factor
            ) order by sequence_no,effective_step_key) from dl_steps),'[]'::jsonb),
            'skus', coalesce((select jsonb_agg(jsonb_build_object(
                'sku_id',sku_id,
                'pack_size',pack_size,
                'pack_uom',pack_uom,
                'sku_base_qty_per_unit',sku_base_qty_per_unit,
                'sku_within_product_share',sku_within_product_share,
                'allocation_status',direct_labour_allocation_status,
                'allocation_reason_code',allocation_reason_code,
                'product_allocation',product_direct_labour_allocation,
                'cost_per_base_uom',direct_labour_cost_per_base_uom,
                'cost_per_sku_unit',direct_labour_cost_per_sku,
                'resolved_sales_units',resolved_sales_units,
                'resolved_sales_base_qty',resolved_sales_base_qty
            ) order by sku_id) from dl_skus),'[]'::jsonb),
            'reconciliation', (select j from dl_recon)
        ) else null end,
        'production_overhead', case when exists(select 1 from pohw) then jsonb_build_object(
            'policy', (select jsonb_build_object(
                'policy_id',id,
                'policy_code',policy_code,
                'policy_version',policy_version,
                'formula_type',formula_type,
                'status',status,
                'effective_from',effective_from,
                'effective_to',effective_to,
                'approval_reference',approval_reference,
                'policy_note',policy_note,
                'behaviour_multipliers_currently_neutral', not exists(select 1 from costing.production_overhead_behaviour_factor f where f.policy_id=id and f.factor<>1),
                'resource_multipliers_currently_neutral', not exists(select 1 from costing.production_overhead_resource_factor f where f.policy_id=id and f.factor<>1)
            ) from poh_policy),
            'workload', (select jsonb_build_object(
                'workload_status',workload_status,
                'workload_reason_code',workload_reason_code,
                'workload_note',workload_note,
                'route_family_id',route_family_id,
                'family_route_id',family_route_id,
                'product_route_id',product_route_id,
                'effective_route_source',effective_route_source,
                'preferred_batch_size',preferred_batch_size,
                'monthly_product_base_qty',monthly_product_base_qty,
                'monthly_driver_status',monthly_driver_status,
                'monthly_batch_equivalents',monthly_batch_equivalents,
                'rounded_batch_count',rounded_batch_count,
                'route_factor',route_factor,
                'product_workload_units',workload_units,
                'recipient_product_count',recipient_product_count,
                'ready_product_count',ready_product_count,
                'blocked_product_count',blocked_product_count,
                'workload_coverage_ratio',workload_coverage_ratio,
                'company_ready_workload_units',company_ready_workload_units,
                'product_workload_share',(select max(product_workload_share) from poh_skus),
                'pool_amount',(select max(production_overhead_pool_amount) from poh_skus),
                'product_allocation',(select max(product_production_overhead_allocation) from poh_skus),
                'pool_snapshot_id',pool_snapshot_id
            ) from pohw),
            'steps', coalesce((select jsonb_agg(jsonb_build_object(
                'sequence_no',sequence_no,
                'effective_step_key',effective_step_key,
                'source_type',source_type,
                'activity_id',activity_id,
                'activity_name',activity_name,
                'cost_centre_id',cost_centre_id,
                'cost_centre_code',cost_centre_code,
                'cost_centre_name',cost_centre_name,
                'cost_centre_pool_scope',cost_centre_pool_scope,
                'production_overhead_scope',production_overhead_scope,
                'scope_factor',scope_factor,
                'scope_factor_note',scope_factor_note,
                'behaviour_code',behaviour_code,
                'behaviour_factor',behaviour_factor,
                'behaviour_factor_note',behaviour_factor_note,
                'resource_class_code',resource_class_code,
                'resource_factor',resource_factor,
                'resource_factor_note',resource_factor_note,
                'expected_occurrence_count',expected_occurrence_count,
                'standard_cycle_count',standard_cycle_count,
                'step_factor',step_factor
            ) order by sequence_no,effective_step_key) from poh_steps),'[]'::jsonb),
            'skus', coalesce((select jsonb_agg(jsonb_build_object(
                'sku_id',sku_id,
                'pack_size',pack_size,
                'pack_uom',pack_uom,
                'sku_base_qty_per_unit',sku_base_qty_per_unit,
                'monthly_sku_base_qty',monthly_sku_base_qty,
                'sku_within_product_share',sku_within_product_share,
                'allocation_status',allocation_status,
                'allocation_reason_code',allocation_reason_code,
                'product_allocation',product_production_overhead_allocation,
                'cost_per_base_uom',production_overhead_cost_per_base_uom,
                'cost_per_sku_unit',production_overhead_cost_per_sku
            ) order by sku_id) from poh_skus),'[]'::jsonb),
            'reconciliation', (select j from poh_recon)
        ) else null end,
        'management_note', 'Frozen exact-run evidence. Route classifications are authoring inputs; factor values and monetary outputs shown here are the factors captured by this refresh run. Current route edits do not rewrite historical explain evidence.'
    ) into v_result;

    return v_result;
end;
$function$;

-- public.rpc_preview_direct_labour_shadow_monetary_reconciliation(p_policy_id bigint, p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_reference_pool_amount numeric, p_route_family_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=1b3972e62af8c5248d4dec2d838ee472
CREATE OR REPLACE FUNCTION public.rpc_preview_direct_labour_shadow_monetary_reconciliation(p_policy_id bigint, p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_reference_pool_amount numeric, p_route_family_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
begin
    perform public.require_permission('module:production-route-manager', false);

    return costing.fn_preview_direct_labour_shadow_monetary_reconciliation(
        p_policy_id,
        p_period_start,
        p_valuation_date,
        p_refresh_run_id,
        p_reference_pool_amount,
        p_route_family_id
    );
end;
$function$;

-- public.rpc_preview_direct_labour_shadow_workload(p_policy_id bigint, p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_route_family_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=546d491f18a9ace07255378079bd06b0
CREATE OR REPLACE FUNCTION public.rpc_preview_direct_labour_shadow_workload(p_policy_id bigint, p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_route_family_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
begin
    perform public.require_permission('module:production-route-manager',false);
    return costing.fn_preview_direct_labour_shadow_workload(
        p_policy_id,p_period_start,p_valuation_date,p_refresh_run_id,p_route_family_id
    );
end;
$function$;

-- public.rpc_preview_production_overhead_workload(p_policy_id bigint, p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_route_family_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=6b3c0864481fb4d696df30e4b7420260
CREATE OR REPLACE FUNCTION public.rpc_preview_production_overhead_workload(p_policy_id bigint, p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_route_family_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
begin
    perform public.require_permission('module:production-route-manager',false);
    return costing.fn_preview_production_overhead_workload(p_policy_id,p_period_start,p_valuation_date,p_refresh_run_id,p_route_family_id);
end;
$function$;

-- public.rpc_preview_shared_standard_batch_route_foundation(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_route_family_id bigint); owner=postgres; acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}; md5=dee57ae9d5a423382342a622c3514ff6
CREATE OR REPLACE FUNCTION public.rpc_preview_shared_standard_batch_route_foundation(p_period_start date, p_valuation_date date, p_refresh_run_id bigint, p_route_family_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'costing', 'pg_temp'
AS $function$
begin
    perform public.require_permission(
        'module:production-route-manager',
        false
    );

    return costing.fn_preview_shared_standard_batch_route_foundation(
        p_period_start,
        p_valuation_date,
        p_refresh_run_id,
        p_route_family_id
    );
end;
$function$;
DROP FUNCTION public.rpc_assert_regional_run_details(bigint);
-- Preserve install receipts. Fail the whole rollback if any original changed.
DO $receipt$
DECLARE restored integer;
BEGIN
 WITH previous_install AS (
  SELECT DISTINCT ON (r.schema_name,r.function_name) r.*
  FROM costing_retention.read_guard_receipt r
  JOIN costing_retention.read_guard_manifest m USING (schema_name,function_name)
  WHERE r.outcome='INSTALLED'
  ORDER BY r.schema_name,r.function_name,r.id DESC
 )
 INSERT INTO costing_retention.read_guard_receipt(schema_name,function_name,identity_args,md5_before,md5_after,outcome)
 SELECT r.schema_name,r.function_name,r.identity_args,r.md5_after,r.md5_before,'ROLLED_BACK'
 FROM previous_install r JOIN pg_namespace n ON n.nspname=r.schema_name
 JOIN pg_proc p ON p.pronamespace=n.oid AND p.proname=r.function_name
 WHERE pg_get_function_identity_arguments(p.oid)=r.identity_args AND md5(pg_get_functiondef(p.oid))=r.md5_before;
 GET DIAGNOSTICS restored=ROW_COUNT;
 IF restored<>20 OR md5(pg_get_functiondef('costing_retention.fn_verify_run_details(bigint,boolean)'::regprocedure))
      IS DISTINCT FROM '4e15d21a7ce711906d58c7b477b1e2b9'
 THEN RAISE EXCEPTION 'Restored original definition drift (% of 20 readers)',restored; END IF;
END $receipt$;
DELETE FROM costing_retention.read_guard_manifest WHERE schema_name='public' AND function_name IN ('rpc_get_monthly_allocation_driver_trace','rpc_get_route_workload_management_explain_core');
UPDATE costing_retention.read_guard_manifest SET status='DEFERRED' WHERE schema_name='public' AND function_name='rpc_get_route_family_onboarding_status';
UPDATE costing_retention.read_guard_manifest SET status='DEFERRED' WHERE schema_name='public' AND function_name='rpc_get_product_sku_readiness';
COMMIT;
