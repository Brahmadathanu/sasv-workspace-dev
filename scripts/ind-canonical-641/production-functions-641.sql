SET check_function_bodies=off;
CREATE OR REPLACE FUNCTION public.compute_idempotency_key(p_job_type text, p_params jsonb)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
  SELECT
    CASE p_job_type
      -- Keep all your special deterministic keys as-is
      WHEN 'FETCH_XML' THEN coalesce(p_params->>'save_key','?')

      WHEN 'UPSERT_VREG_SALES'    THEN 'vreg:'    || coalesce(p_params->>'vreg_date','?')
      WHEN 'UPSERT_DAYBOOK_SALES' THEN 'daybook:' || coalesce(p_params->>'voucher_date','?')
                                          || '|' || coalesce(p_params->>'company','?')

      WHEN 'UPSERT_RM_PM_ISSUES'  THEN 'rm_pm_issues:' || coalesce(p_params->>'vreg_date','?')

      WHEN 'PARSE_GROUP_OUTSTANDING'           THEN 'go:'  || coalesce(p_params->>'as_of_date','?')
                                                   || '|' || coalesce(p_params->>'group_name','?')
      WHEN 'PARSE_GROUP_OUTSTANDING_CREDITORS' THEN 'go_creditors:' || coalesce(p_params->>'as_of_date','?')
      WHEN 'PARSE_MONTHLY_GROUP_SUMMARY'       THEN 'mg:'  || coalesce(p_params->>'as_of_date','?')
                                                   || '|' || coalesce(p_params->>'tally_group','?')

      WHEN 'PARSE_RM_STOCK_SNAPSHOT'           THEN 'rm_stock:'      || coalesce(p_params->>'as_of_date','?')
      WHEN 'PARSE_RM_INWARD_SNAPSHOT'          THEN 'rm_inward:'     || coalesce(p_params->>'as_of_date','?')
      WHEN 'PARSE_PLM_STOCK_SNAPSHOT'          THEN 'plm_stock:'     || coalesce(p_params->>'as_of_date','?')
      WHEN 'PARSE_FUEL_STOCK_SNAPSHOT'         THEN 'fuel_stock:'    || coalesce(p_params->>'as_of_date','?')
      WHEN 'PARSE_CONSUMABLES_STOCK_SNAPSHOT'  THEN 'cons_stock:'    || coalesce(p_params->>'as_of_date','?')
      WHEN 'PARSE_PURCHASE_ORDERS'             THEN 'po:'            || coalesce(p_params->>'as_of_date','?')
      WHEN 'PARSE_STOCK'                       THEN 'fg_stock:'      || coalesce(p_params->>'as_of_date','?')
                                                   || '|' || coalesce(p_params->>'godown_label','?')
      WHEN 'PARSE_FG_TRANSFER_SNAPSHOT'        THEN 'fg_xfer:'       || coalesce(p_params->>'as_of_date','?')
                                                   || '|' || coalesce(p_params->>'store','?')

      WHEN 'PARSE_CONSUMABLES_MONTHLY'         THEN 'cons_monthly:'  || coalesce(p_params->>'fy_start_date','?')
                                                   || '|' || coalesce(p_params->>'item_name','?')

      WHEN 'CLEAN_STORAGE'                     THEN 'clean:' || coalesce(p_params->>'bucket','?')
                                                   || '|' || coalesce(p_params->>'key','?')

      -- Fallback: MD5 of the JSON text (no extensions required)
      ELSE p_job_type || ':' || md5(coalesce(p_params::text, ''))
    END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_all_daily_heavy(p_date date, p_company text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
BEGIN
  -- Stock and snapshots
  PERFORM public.enqueue_daily_stock_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_rm_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_plm_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_fuel_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_consumables_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_purchase_orders_jobs(p_date, p_company);
  PERFORM public.enqueue_group_outstanding_sundry_debtors_jobs(p_date, p_company);
  PERFORM public.enqueue_group_outstanding_sundry_creditors_jobs(p_date, p_company);
  PERFORM public.enqueue_group_outstanding_interunit_creditors_jobs(p_date, p_company);
  PERFORM public.enqueue_monthly_cashflow_jobs(p_date, p_company);

  -- Expenses snapshot for costing overhead provision and monitoring.
  -- The enqueue function derives the financial-year start from p_date.
  -- Non-month-end daily snapshots are stored but ignored by the costing provision view.
  PERFORM public.enqueue_direct_expenses_jobs(p_date, p_company);
  PERFORM public.enqueue_indirect_expenses_jobs(p_date, p_company);

  -- FG transfer: wide recent correction window
  PERFORM public.enqueue_fg_transfer_recent_window(p_date, p_company, 5);

  -- VREG: full 45-day correctness window
  PERFORM public.enqueue_vreg_fetch_recent_window(p_date, p_company, 45, true);
  PERFORM public.enqueue_vreg_sales_recent_window(p_date, p_company, 45);
  PERFORM public.enqueue_vreg_purchases_recent_window(p_date, p_company, 45);
  PERFORM public.enqueue_rm_pm_issues_recent_window(p_date, p_company, 45);
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_all_daily_light(p_date date, p_company text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
BEGIN
  -- Stock and snapshots (same as before)
  PERFORM public.enqueue_daily_stock_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_rm_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_plm_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_fuel_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_consumables_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_purchase_orders_jobs(p_date, p_company);
  PERFORM public.enqueue_group_outstanding_sundry_debtors_jobs(p_date, p_company);
  PERFORM public.enqueue_group_outstanding_sundry_creditors_jobs(p_date, p_company);
  PERFORM public.enqueue_group_outstanding_interunit_creditors_jobs(p_date, p_company);
  PERFORM public.enqueue_monthly_cashflow_jobs(p_date, p_company);

  -- FG transfer: short recent correction window
  PERFORM public.enqueue_fg_transfer_recent_window(p_date, p_company, 3);

  -- VREG: only for p_date
  PERFORM public.enqueue_vreg_fetch_recent_window(p_date, p_company, 1, true);
  PERFORM public.enqueue_vreg_sales_recent_window(p_date, p_company, 1);
  PERFORM public.enqueue_vreg_purchases_recent_window(p_date, p_company, 1);
  PERFORM public.enqueue_rm_pm_issues_recent_window(p_date, p_company, 1);
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_consumables_monthly_jobs(p_date date, p_company text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_fy_start_date  date := make_date(
                        CASE WHEN extract(month from p_date) >= 4
                             THEN extract(year from p_date)::int
                             ELSE extract(year from p_date)::int - 1
                        END, 4, 1);
  v_fy_end_date    date := (v_fy_start_date + interval '1 year' - interval '1 day')::date;

  v_from_ymd       text := to_char(v_fy_start_date, 'YYYYMMDD');
  v_to_ymd         text := to_char(v_fy_end_date,   'YYYYMMDD');
  v_fy_dash        text := to_char(v_fy_start_date, 'YYYY-MM-DD');
  v_req_path       text := 'D:\\tally-agent\\config\\requests\\item_monthly_summary_request.xml';
BEGIN
  WITH latest_fuel AS (SELECT max(as_of_date) d FROM public.tally_fuel_stock_snapshot),
       latest_plm  AS (SELECT max(as_of_date) d FROM public.tally_consumables_stock_snapshot),
       items AS (
         SELECT tally_item_name AS item_name, 'RM Consumable'::text AS group_name
         FROM public.tally_fuel_stock_snapshot
         WHERE as_of_date = (SELECT d FROM latest_fuel)
         UNION
         SELECT tally_item_name AS item_name, 'PLM Consumable'::text AS group_name
         FROM public.tally_consumables_stock_snapshot
         WHERE as_of_date = (SELECT d FROM latest_plm)
       )
  INSERT INTO etl_jobs (job_type, params, priority)
  -- FETCH for ALL items
  SELECT
    'FETCH_XML',
    jsonb_build_object(
      'request_path', v_req_path,
      'save_key',     'raw/'||v_fy_dash||'/consumables/'||
                      regexp_replace(replace(replace(replace(item_name,'/','_'),'\\','_'),' ','_'),
                                     '[^A-Za-z0-9_]+', '', 'g')||'.xml',
      'tokens',       jsonb_build_object(
                        'COMPANY', p_company,
                        'FROM',    v_from_ymd,
                        'TO',      v_to_ymd,
                        'ITEM',    item_name
                      )
    ),
    1
  FROM items
  UNION ALL
  -- PARSE for ALL items (parser must upsert idempotently)
  SELECT
    'PARSE_CONSUMABLES_MONTHLY',
    jsonb_build_object(
      'source_key',    'raw/'||v_fy_dash||'/consumables/'||
                       regexp_replace(replace(replace(replace(item_name,'/','_'),'\\','_'),' ','_'),
                                      '[^A-Za-z0-9_]+', '', 'g')||'.xml',
      'fy_start_date', v_fy_dash,
      'item_name',     item_name,
      'group_name',    group_name
    ),
    5
  FROM items;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_daily_consumables_snapshot_jobs(p_date date, p_company text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  fy_start_date date := make_date(
    case when extract(month from p_date) >= 4 then extract(year from p_date)::int
         else (extract(year from p_date)::int - 1)
    end, 4, 1
  );
  from_ymd  text := to_char(fy_start_date,'YYYYMMDD');
  to_ymd    text := to_char(p_date,'YYYYMMDD');
  ymd_dash  text := to_char(p_date,'YYYY-MM-DD');
begin
  -- FETCH (FY-to-date)
  insert into etl_jobs (job_type, params, priority) values
  (
    'FETCH_XML',
    jsonb_build_object(
      'request_path','D:\\tally-agent\\config\\requests\\consumables_stock_and_rate_request.xml',
      'save_key',     'raw/'||ymd_dash||'/consumables_stock_and_rate.xml',
      'tokens',       jsonb_build_object('COMPANY', p_company, 'FROM', from_ymd, 'TO', to_ymd)
    ),
    1
  ),
  -- PARSE → tally_consumables_stock_snapshot
  (
    'PARSE_CONSUMABLES_STOCK_SNAPSHOT',
    jsonb_build_object(
      'source_key', 'raw/'||ymd_dash||'/consumables_stock_and_rate.xml',
      'as_of_date', ymd_dash
    ),
    5
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_daily_fuel_snapshot_jobs(p_date date, p_company text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  fy_start_date date := make_date(
    case when extract(month from p_date) >= 4 then extract(year from p_date)::int
         else (extract(year from p_date)::int - 1)
    end, 4, 1
  );
  from_ymd  text := to_char(fy_start_date,'YYYYMMDD');
  to_ymd    text := to_char(p_date,'YYYYMMDD');
  ymd_dash  text := to_char(p_date,'YYYY-MM-DD');
begin
  -- FETCH (FY-to-date)
  insert into etl_jobs (job_type, params, priority) values
  (
    'FETCH_XML',
    jsonb_build_object(
      'request_path','D:\\tally-agent\\config\\requests\\fuel_items_stock_and_rate_request.xml',
      'save_key',     'raw/'||ymd_dash||'/fuel_items_stock_and_rate.xml',
      'tokens',       jsonb_build_object('COMPANY', p_company, 'FROM', from_ymd, 'TO', to_ymd)
    ),
    1
  ),
  -- PARSE → tally_fuel_stock_snapshot
  (
    'PARSE_FUEL_STOCK_SNAPSHOT',
    jsonb_build_object(
      'source_key', 'raw/'||ymd_dash||'/fuel_items_stock_and_rate.xml',
      'as_of_date', ymd_dash
    ),
    5
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.rpc_enqueue_job(p_job_type text, p_params jsonb, p_priority integer DEFAULT 50)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := gen_random_uuid();
begin
  if not is_etl_admin(auth.uid()) then
    raise exception 'not authorized';
  end if;

  -- allowlist job types to avoid typos / abuse
  if p_job_type not in (
    'TEST','FETCH_XML','PARSE_STOCK','PARSE_RM_STOCK_SNAPSHOT',
    'PARSE_RM_INWARD_SNAPSHOT','PARSE_PLM_STOCK_SNAPSHOT',
    'PARSE_FUEL_STOCK_SNAPSHOT','PARSE_CONSUMABLES_STOCK_SNAPSHOT',
    'PARSE_PURCHASE_ORDERS','PARSE_GROUP_OUTSTANDING',
    'PARSE_EXPENSES_SNAPSHOT','PARSE_MONTHLY_GROUP_SUMMARY',
    'PARSE_FG_TRANSFER_SNAPSHOT','UPSERT_VREG_SALES',
    'PARSE_CONSUMABLES_MONTHLY','CLEAN_STORAGE'
  ) then
    raise exception 'unsupported job_type: %', p_job_type;
  end if;

  insert into etl_jobs(id, job_type, status, params, priority)
  values (v_id, p_job_type, 'queued', coalesce(p_params,'{}'::jsonb), coalesce(p_priority,50));

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_run_master_aggregator(p_date date, p_company text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_etl_admin(auth.uid()) then
    raise exception 'not authorized';
  end if;

  -- call your existing orchestrators
  perform enqueue_all_daily_jobs(p_date, p_company);
  perform enqueue_daily_rm_snapshot_jobs(p_date, p_company);
  perform enqueue_daily_plm_snapshot_jobs(p_date, p_company);
  perform enqueue_daily_fuel_snapshot_jobs(p_date, p_company);
  perform enqueue_daily_consumables_snapshot_jobs(p_date, p_company);
  perform enqueue_daily_purchase_orders_jobs(p_date, p_company);
  perform enqueue_fg_transfer_jobs(p_date, p_company);
  perform enqueue_expenses_jobs(p_date, p_company, null);
  -- add/remove as needed

  return 'ok';
end;
$function$;

CREATE OR REPLACE FUNCTION public.build_preset_jobs(p_preset text, p_ctx jsonb)
 RETURNS SETOF job_spec
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  -- context from UI (with defaults)
  ymd_dash text := coalesce(p_ctx->>'ymdDash', to_char(current_date,'YYYY-MM-DD'));
  ymd      text := replace(ymd_dash, '-', '');
  company  text := coalesce(p_ctx->>'company', 'SASV 2025-2026');
  godown   text := nullif(p_ctx->>'godown','');
  add_fetch boolean := coalesce((p_ctx->>'addFetch')::boolean, true);
  add_parse boolean := coalesce((p_ctx->>'addParse')::boolean, true);

  req_path text;
  save_key text;
begin
  /* ---------- Stock (Godown) ---------- */
  if p_preset = 'stock_ik' then
    req_path := 'D:\tally-agent\config\requests\godownSummary_IK_request.xml';
    save_key := format('raw/%s/godownSummary_IK.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', req_path,
        'save_key', save_key,
        'tokens', jsonb_build_object('TODAY', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_STOCK', jsonb_build_object(
        'source_key', save_key,
        'godown_label', 'Head Office Depot - IK',
        'as_of_date', ymd_dash
      ))::public.job_spec;
    end if;
    return;
  end if;

  if p_preset = 'stock_ok' then
    req_path := 'D:\tally-agent\config\requests\godownSummary_OK_request.xml';
    save_key := format('raw/%s/godownSummary_OK.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', req_path,
        'save_key', save_key,
        'tokens', jsonb_build_object('TODAY', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_STOCK', jsonb_build_object(
        'source_key', save_key,
        'godown_label', 'Head Office Depot - OK',
        'as_of_date', ymd_dash
      ))::public.job_spec;
    end if;
    return;
  end if;

  if p_preset = 'stock_kkd' then
    req_path := 'D:\tally-agent\config\requests\godownSummary_KKD_request.xml';
    save_key := format('raw/%s/godownSummary_KKD.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', req_path,
        'save_key', save_key,
        'tokens', jsonb_build_object('TODAY', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_STOCK', jsonb_build_object(
        'source_key', save_key,
        'godown_label', 'Kozhikode Depot',
        'as_of_date', ymd_dash
      ))::public.job_spec;
    end if;
    return;
  end if;

  /* ---------- RM / PLM / Fuel / Consumables ---------- */
  if p_preset = 'rm_stock' then
    save_key := format('raw/%s/rm_stock_and_rate.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', 'D:\tally-agent\config\requests\rm_stock_and_rate_request.xml',
        'save_key', save_key,
        'tokens', jsonb_build_object('COMPANY', company, 'FROM', ymd, 'TO', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_RM_STOCK_SNAPSHOT', jsonb_build_object(
        'source_key', save_key,
        'as_of_date', ymd_dash,
        'target_godown', coalesce(godown, 'Warehouse No.2 (Ready to Use)')
      ))::public.job_spec;
      return next ('PARSE_RM_INWARD_SNAPSHOT', jsonb_build_object(
        'source_key', save_key,
        'as_of_date', ymd_dash,
        'target_godown', coalesce(godown, 'Warehouse No.2 (Ready to Use)')
      ))::public.job_spec;
    end if;
    return;
  end if;

  if p_preset = 'plm_stock' then
    save_key := format('raw/%s/plm_stock_and_rate.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', 'D:\tally-agent\config\requests\plm_stock_and_rate_request.xml',
        'save_key', save_key,
        'tokens', jsonb_build_object('COMPANY', company, 'FROM', ymd, 'TO', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_PLM_STOCK_SNAPSHOT', jsonb_build_object(
        'source_key', save_key,
        'as_of_date', ymd_dash
      ))::public.job_spec;
    end if;
    return;
  end if;

  if p_preset = 'fuel_stock' then
    save_key := format('raw/%s/fuel_items_stock_and_rate.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', 'D:\tally-agent\config\requests\fuel_items_stock_and_rate_request.xml',
        'save_key', save_key,
        'tokens', jsonb_build_object('COMPANY', company, 'FROM', ymd, 'TO', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_FUEL_STOCK_SNAPSHOT', jsonb_build_object(
        'source_key', save_key,
        'as_of_date', ymd_dash
      ))::public.job_spec;
    end if;
    return;
  end if;

  if p_preset = 'consumables_stock' then
    save_key := format('raw/%s/consumables_stock_and_rate.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', 'D:\tally-agent\config\requests\consumables_stock_and_rate_request.xml',
        'save_key', save_key,
        'tokens', jsonb_build_object('COMPANY', company, 'FROM', ymd, 'TO', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_CONSUMABLES_STOCK_SNAPSHOT', jsonb_build_object(
        'source_key', save_key,
        'as_of_date', ymd_dash
      ))::public.job_spec;
    end if;
    return;
  end if;

  /* ---------- Purchase ---------- */
  if p_preset = 'purchase_orders' then
    save_key := format('raw/%s/purchase_orders.xml', ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', 'D:\tally-agent\config\requests\purchase_orders_request.xml',
        'save_key', save_key,
        'tokens', jsonb_build_object('COMPANY', company, 'FROM', ymd, 'TO', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('PARSE_PURCHASE_ORDERS', jsonb_build_object(
        'source_key', save_key,
        'as_of_date', ymd_dash
      ))::public.job_spec;
    end if;
    return;
  end if;

  /* ---------- Group Outstanding ---------- */
  if p_preset = 'go_debtors' then
    return next ('PARSE_GROUP_OUTSTANDING', jsonb_build_object(
      'as_of_date', ymd_dash,
      'group_name', 'Sundry Debtors',
      'source_key', format('raw/%s/group_outstanding_sundry_debtors.xml', ymd_dash)
    ))::public.job_spec;
    return;
  end if;

  if p_preset = 'go_creditors' then
    return next ('PARSE_GROUP_OUTSTANDING', jsonb_build_object(
      'as_of_date', ymd_dash,
      'group_name', 'Sundry Creditors',
      'source_key', format('raw/%s/group_outstanding_sundry_creditors.xml', ymd_dash)
    ))::public.job_spec;
    return;
  end if;

  if p_preset = 'go_interunit_creditors' then
    return next ('PARSE_GROUP_OUTSTANDING', jsonb_build_object(
      'as_of_date', ymd_dash,
      'group_name', 'Interunit Creditors',
      'source_key', format('raw/%s/group_outstanding_interunit_creditors.xml', ymd_dash)
    ))::public.job_spec;
    return;
  end if;

  /* ---------- Monthly Group Summary ---------- */
  if p_preset = 'mg_duties' then
    return next ('PARSE_MONTHLY_GROUP_SUMMARY', jsonb_build_object(
      'as_of_date', ymd_dash,
      'tally_group', 'Duties & Taxes',
      'source_key', format('raw/%s/duties_and_taxes.xml', ymd_dash)
    ))::public.job_spec; return;
  end if;

  if p_preset = 'mg_capital' then
    return next ('PARSE_MONTHLY_GROUP_SUMMARY', jsonb_build_object(
      'as_of_date', ymd_dash,
      'tally_group', 'Capital Account',
      'source_key', format('raw/%s/capital_accounts.xml', ymd_dash)
    ))::public.job_spec; return;
  end if;

  if p_preset = 'mg_secured' then
    return next ('PARSE_MONTHLY_GROUP_SUMMARY', jsonb_build_object(
      'as_of_date', ymd_dash,
      'tally_group', 'Secured Loans',
      'source_key', format('raw/%s/secured_loans.xml', ymd_dash)
    ))::public.job_spec; return;
  end if;

  if p_preset = 'mg_unsecured' then
    return next ('PARSE_MONTHLY_GROUP_SUMMARY', jsonb_build_object(
      'as_of_date', ymd_dash,
      'tally_group', 'Unsecured Loans',
      'source_key', format('raw/%s/unsecured_loans.xml', ymd_dash)
    ))::public.job_spec; return;
  end if;

  /* ---------- Sales ---------- */
  if p_preset = 'vreg_sales' then
    save_key := format('raw/%s/voucher_register_%s.xml', ymd_dash, ymd_dash);
    if add_fetch then
      return next ('FETCH_XML', jsonb_build_object(
        'request_path', 'D:\tally-agent\config\requests\vreg_sales_request.xml',
        'save_key', save_key,
        'tokens', jsonb_build_object('COMPANY', company, 'DAY', ymd)
      ))::public.job_spec;
    end if;
    if add_parse then
      return next ('UPSERT_VREG_SALES', jsonb_build_object(
        'vreg_date', ymd_dash,
        'source_key', save_key
      ))::public.job_spec;
    end if;
    return;
  end if;

  if p_preset = 'daybook_sales' then
    -- no fetch; server writes from source system
    return next ('UPSERT_DAYBOOK_SALES', jsonb_build_object(
      'voucher_date', ymd_dash,
      'company', company
    ))::public.job_spec;
    return;
  end if;

if p_preset = 'rm_pm_issues' then
  return next (
    'UPSERT_RM_PM_ISSUES',
    jsonb_build_object(
      -- agent requires this exact key (YYYY-MM-DD)
      'vreg_date', coalesce(p_ctx->>'ymdDash', to_char(current_date,'YYYY-MM-DD'))
      -- add more keys only if your agent's upsert_rm_pm_issues(p) uses them
      -- e.g. 'company', coalesce(p_ctx->>'company','SASV 2025-2026')
    )
  )::public.job_spec;
  return;
end if;

  -- Fallback
  raise exception 'Unknown preset: %', p_preset;
end
$function$;

CREATE OR REPLACE FUNCTION public.get_mis_inventory_scope_analytics(p_source_kind text DEFAULT 'all'::text, p_search text DEFAULT ''::text, p_exception text DEFAULT 'all'::text, p_subcategory_id bigint DEFAULT NULL::bigint, p_group_id bigint DEFAULT NULL::bigint, p_subgroup_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE r jsonb;
BEGIN
  IF NOT COALESCE((SELECT app_private.ei_read_lens('materials')),false) THEN RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501'; END IF;
  WITH s AS MATERIALIZED (SELECT * FROM app_private.ei_inventory_scope(p_source_kind, p_search, p_exception, p_subcategory_id, p_group_id, p_subgroup_id)),
  dates(source_kind,d) AS (SELECT 'rm',max(as_of_date) FROM public.tally_rm_stock_snapshot UNION ALL SELECT 'plm',max(as_of_date) FROM public.tally_plm_stock_snapshot UNION ALL SELECT 'consumable',max(as_of_date) FROM public.tally_consumables_stock_snapshot UNION ALL SELECT 'fuel',max(as_of_date) FROM public.tally_fuel_stock_snapshot),
  dims AS MATERIALIZED (SELECT * FROM app_private.ei_inventory_scope())
  SELECT jsonb_build_object(
    'contract', 'inventory_scope_analytics_v1',
    'as_of', (SELECT CASE WHEN count(d)=4 AND min(d)=max(d) THEN min(d) END FROM dates),
    'source_dates', (SELECT jsonb_object_agg(source_kind,d) FROM dates),
    'report_date', current_date,
    'scope', (SELECT jsonb_build_object('rows', count(*), 'valued_rows', count(*) FILTER (WHERE stock_value IS NOT NULL), 'known_value', sum(stock_value),
                'zero_quantity', count(*) FILTER (WHERE f_zero), 'negative_quantity', count(*) FILTER (WHERE f_negative), 'missing_quantity', count(*) FILTER (WHERE f_missing_quantity),
                'no_usable_rate', count(*) FILTER (WHERE f_no_usable_rate), 'unclassified', count(*) FILTER (WHERE f_unclassified),
                'duplicate_identity_rows', count(*) FILTER (WHERE f_duplicate_identity), 'missing_identity_rows', count(*) FILTER (WHERE f_missing_identity)) FROM s),
    'by_category', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'label', c.label, 'rows', coalesce(g.n, 0), 'known_value', g.v, 'no_usable_rate', coalesce(g.gap, 0), 'in_stock_rows', coalesce(g.in_stock,0), 'zero_rows', coalesce(g.zero_rows,0), 'negative_rows', coalesce(g.negative_rows,0), 'missing_quantity_rows', coalesce(g.missing_rows,0)) ORDER BY c.ord), '[]'::jsonb)
                    FROM (VALUES ('RM','Raw Material',1),('PM','Packing Material',2),('IND','Indirect Materials & Utilities',3),('UNCLASSIFIED','Unclassified',4)) AS c(code,label,ord)
                    LEFT JOIN (SELECT CASE WHEN f_unclassified THEN 'UNCLASSIFIED' ELSE category_code END category_code, count(*) n, sum(stock_value) v, count(*) FILTER (WHERE f_no_usable_rate) gap, count(*) FILTER (WHERE qty_value > 0) in_stock, count(*) FILTER (WHERE f_zero) zero_rows, count(*) FILTER (WHERE f_negative) negative_rows, count(*) FILTER (WHERE f_missing_quantity) missing_rows FROM s GROUP BY 1) g ON g.category_code = c.code),
    'by_subcategory', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', subcategory_id, 'category_code', category_code, 'label', coalesce(subcategory_label,'Unclassified'), 'rows', n, 'known_value', v) ORDER BY v DESC NULLS LAST, subcategory_label), '[]'::jsonb)
                       FROM (SELECT subcategory_id, category_code, subcategory_label, count(*) n, sum(stock_value) v FROM s WHERE subcategory_id IS NOT NULL GROUP BY 1,2,3) x),
    'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('inv_stock_item_id', inv_stock_item_id, 'code', code, 'item_name', item_name, 'category_label', category_label, 'source_label', source_label, 'stock_value', stock_value, 'uom', uom)
                 ORDER BY stock_value DESC, item_name, inv_stock_item_id), '[]'::jsonb)
            FROM (SELECT * FROM s WHERE stock_value > 0 ORDER BY stock_value DESC, item_name, inv_stock_item_id LIMIT 10) t),
    'dimensions', jsonb_build_object(
      'subcategories', (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', subcategory_id, 'category_code', category_code, 'name', subcategory_label)), '[]'::jsonb) FROM dims WHERE subcategory_id IS NOT NULL),
      'groups',        (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', group_id, 'subcategory_id', subcategory_id, 'name', group_label)), '[]'::jsonb) FROM dims WHERE group_id IS NOT NULL),
      'subgroups',     (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', subgroup_id, 'group_id', group_id, 'name', subgroup_label)), '[]'::jsonb) FROM dims WHERE subgroup_id IS NOT NULL))
  ) INTO r;
  RETURN r;
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.ei_alerts_reporting_signals(p_closed_bucket timestamp with time zone)
 RETURNS TABLE(area text, source_transition_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
 WITH accepted AS MATERIALIZED (
   SELECT job_type,params,finished_at
   FROM public.etl_jobs
   WHERE status='done' AND finished_at>p_closed_bucket-interval '2 days'
     AND finished_at<=p_closed_bucket AND params->>'validation_status'='ACCEPTED'
     AND job_type IN ('UPSERT_VREG_SALES','PARSE_GROUP_OUTSTANDING','PARSE_STOCK',
       'FINALIZE_FG_TRANSFER_SNAPSHOT','PARSE_RM_STOCK_SNAPSHOT','PARSE_RM_RMS_STOCK_SNAPSHOT',
       'PARSE_PLM_STOCK_SNAPSHOT','PARSE_CONSUMABLES_STOCK_SNAPSHOT','PARSE_FUEL_STOCK_SNAPSHOT')
 ), reports AS MATERIALIZED (
   SELECT j.jobname,max(r.end_time) AS end_time
   FROM (SELECT jobid,status,end_time FROM cron.job_run_details ORDER BY runid DESC LIMIT 8192) r
   JOIN cron.job j USING (jobid)
   WHERE r.status='succeeded' AND r.end_time>p_closed_bucket-interval '2 days'
     AND r.end_time<=p_closed_bucket AND j.jobname IN ('refresh_sales_monthly_0315_IST','maybe_push_stock_HALF_HOURLY_IST',
     'maybe_push_stock_CATCHUP_IST_2355','refresh_mv_tally_fg_transfer_snapshot_latest',
     'refresh_mv_production_priority_queue_current_month_every_4h')
   GROUP BY j.jobname
 ), current_snapshot AS (
   SELECT (SELECT max(as_of_date) FROM public.sku_stock_snapshot) stock_date,
          (SELECT max(as_of_date) FROM public.tally_group_outstanding_snapshot
            WHERE group_name='Sundry Debtors') finance_date
 ), domain_events(area, event_at) AS (
   SELECT 'SALES',max(finished_at) FROM accepted WHERE job_type='UPSERT_VREG_SALES'
   UNION ALL SELECT 'SALES',end_time FROM reports WHERE jobname='refresh_sales_monthly_0315_IST'
   UNION ALL SELECT 'FINANCE',max(a.finished_at) FROM accepted a CROSS JOIN current_snapshot s
     WHERE a.job_type='PARSE_GROUP_OUTSTANDING' AND a.params->>'group_name'='Sundry Debtors'
       AND a.params->>'as_of_date'=s.finance_date::text
   UNION ALL SELECT 'FINISHED_GOODS',max(r.end_time)
     FROM reports r CROSS JOIN current_snapshot s
     WHERE r.jobname IN ('maybe_push_stock_HALF_HOURLY_IST','maybe_push_stock_CATCHUP_IST_2355')
       AND EXISTS (SELECT FROM accepted a WHERE a.job_type='PARSE_STOCK'
         AND a.params->>'as_of_date'=s.stock_date::text AND a.finished_at<=r.end_time)
   UNION ALL SELECT 'FINISHED_GOODS',max(r.end_time) FROM reports r
     WHERE r.jobname='refresh_mv_tally_fg_transfer_snapshot_latest'
       AND EXISTS (SELECT FROM accepted a WHERE a.job_type='FINALIZE_FG_TRANSFER_SNAPSHOT'
         AND a.finished_at<=r.end_time)
   UNION ALL SELECT 'FINISHED_GOODS',max(closed_at) FROM public.forecast_run
     WHERE module_slot='baseline' AND status='OK' AND closed_at>p_closed_bucket-interval '2 days'
       AND closed_at<=p_closed_bucket
   UNION ALL SELECT 'MATERIALS',max(finished_at) FROM accepted
     WHERE job_type IN ('PARSE_RM_STOCK_SNAPSHOT','PARSE_RM_RMS_STOCK_SNAPSHOT',
       'PARSE_PLM_STOCK_SNAPSHOT','PARSE_CONSUMABLES_STOCK_SNAPSHOT','PARSE_FUEL_STOCK_SNAPSHOT')
   UNION ALL SELECT 'PRODUCTION',end_time FROM reports
     WHERE jobname='refresh_mv_production_priority_queue_current_month_every_4h'
 )
 SELECT domain_events.area,max(event_at) FROM domain_events GROUP BY domain_events.area;
$function$;

RESET check_function_bodies;
