\set ON_ERROR_STOP on
-- Disposable fixture ONLY (#641 IND canonical cutover). Production-shaped pre-image: same table/constraint/index/policy names, same anchor text
-- in the dependent definitions (verified against production by read-only queries), CRLF function bodies as in production.  Never run elsewhere.
CREATE TABLE public.fixture_marker(x int);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
ALTER ROLE service_role BYPASSRLS;   -- as in Supabase
CREATE SCHEMA app_private; CREATE SCHEMA periodic_private;
GRANT USAGE ON SCHEMA public, app_private TO service_role, authenticated, anon;

-- ETL queue --------------------------------------------------------------------------------------------------------------------------------
CREATE TYPE public.job_spec AS (job_type text, params jsonb);
CREATE TABLE public.etl_jobs(id bigserial PRIMARY KEY, job_type text NOT NULL, params jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'queued',
  priority integer NOT NULL DEFAULT 5, created_at timestamptz NOT NULL DEFAULT now(), idempotency_key text);
CREATE UNIQUE INDEX etl_jobs_idemp_key_unique ON public.etl_jobs(idempotency_key) WHERE idempotency_key IS NOT NULL;

-- source tables (production names, constraints, indexes, policies) ------------------------------------------------------------------------
CREATE TABLE public.tally_consumables_stock_snapshot(id bigserial PRIMARY KEY, as_of_date date NOT NULL, tally_item_name text NOT NULL, qty_value numeric NOT NULL,
  rate_value numeric(18,2), source_key text, inserted_at timestamptz DEFAULT now(), CONSTRAINT tally_consumables_stock_snapshot_uniq UNIQUE (as_of_date,tally_item_name));
CREATE INDEX idx_consumables_snapshot_date ON public.tally_consumables_stock_snapshot(as_of_date);
CREATE INDEX idx_consumables_snapshot_item ON public.tally_consumables_stock_snapshot(tally_item_name);
CREATE TABLE public.tally_fuel_stock_snapshot(LIKE public.tally_consumables_stock_snapshot INCLUDING DEFAULTS);
ALTER TABLE public.tally_fuel_stock_snapshot ADD PRIMARY KEY (id), ADD CONSTRAINT tally_fuel_stock_snapshot_uniq UNIQUE (as_of_date,tally_item_name);
CREATE SEQUENCE public.tally_fuel_stock_snapshot_id_seq OWNED BY public.tally_fuel_stock_snapshot.id;
ALTER TABLE public.tally_fuel_stock_snapshot ALTER COLUMN id SET DEFAULT nextval('public.tally_fuel_stock_snapshot_id_seq');
CREATE INDEX idx_fuel_snapshot_date ON public.tally_fuel_stock_snapshot(as_of_date);
CREATE INDEX idx_fuel_snapshot_item ON public.tally_fuel_stock_snapshot(tally_item_name);
CREATE TABLE public.tally_consumables_monthly_snapshot(id bigserial PRIMARY KEY, fy_start_date date NOT NULL, month_start_date date NOT NULL, month_label text NOT NULL,
  tally_item_name text NOT NULL, source_key text, group_name text, out_qty_value numeric, in_qty_value numeric, inserted_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX uq_consumables_monthly_item_month ON public.tally_consumables_monthly_snapshot(fy_start_date,tally_item_name,month_start_date);
CREATE TABLE public.tally_rm_stock_snapshot(as_of_date date, tally_item_name text, qty_value numeric);
CREATE TABLE public.tally_rm_rms_stock_snapshot(as_of_date date, tally_item_name text, qty_value numeric);
CREATE TABLE public.tally_plm_stock_snapshot(as_of_date date, tally_item_name text, qty_value numeric);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',t||'_authenticated_read',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)',t||'_etl_admin_write',t);
  EXECUTE format('CREATE POLICY external_reviewer_quarantine ON public.%I AS RESTRICTIVE FOR ALL USING (true)',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated, service_role',t);
 END LOOP;
END $$;

-- inventory mapping used by the consumption and requirement views ------------------------------------------------------------------------
CREATE TABLE public.inv_uom(id bigint PRIMARY KEY, code text);
CREATE TABLE public.inv_stock_item(id bigint PRIMARY KEY, code text, name text, default_uom_id bigint, active boolean DEFAULT true);
CREATE TABLE public.inv_stock_item_alias(inv_stock_item_id bigint, tally_item_name text, source_system text, status text);
CREATE TABLE public.inv_class_category(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_class_subcategory(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_class_group(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_class_subgroup(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_stock_item_class_map(stock_item_id bigint, category_id bigint, subcategory_id bigint, group_id bigint, subgroup_id bigint);
CREATE TABLE public.v_inv_stock_item_with_class(stock_item_id bigint, category_id bigint, active boolean, subcategory_code text);
CREATE TABLE public.v_mrp_material_gross_requirement_ind(stock_item_id bigint, uom_id bigint, month_start date, gross_required_qty numeric);
CREATE TABLE public.v_proc_indent_line_balance(material_class_id bigint, stock_item_id bigint, uom_id bigint, remaining_qty numeric);
CREATE TABLE public.inv_stock_item_moq_policy(stock_item_id bigint, uom_id bigint, moq_qty numeric, is_active boolean, effective_from date, effective_to date);

-- views (production definitions, same anchor text) -----------------------------------------------------------------------------------------
CREATE VIEW public.v_stock_current_by_item WITH (security_barrier=true, security_invoker=true) AS
 WITH latest_cons AS (SELECT max(tally_consumables_stock_snapshot.as_of_date) AS as_of_date FROM tally_consumables_stock_snapshot),
      latest_fuel AS (SELECT max(tally_fuel_stock_snapshot.as_of_date) AS as_of_date FROM tally_fuel_stock_snapshot),
      cons AS (SELECT s.tally_item_name, s.qty_value, s.rate_value FROM tally_consumables_stock_snapshot s JOIN latest_cons d USING (as_of_date)),
      fuel AS (SELECT s.tally_item_name, s.qty_value, s.rate_value FROM tally_fuel_stock_snapshot s JOIN latest_fuel d USING (as_of_date))
 SELECT 'consumable'::text AS source_kind, a.inv_stock_item_id, c.qty_value, c.rate_value AS avg_rate_value
   FROM cons c JOIN inv_stock_item_alias a ON a.tally_item_name=c.tally_item_name AND a.source_system='tally'
 UNION ALL
 SELECT 'fuel'::text, a.inv_stock_item_id, f.qty_value, f.rate_value
   FROM fuel f JOIN inv_stock_item_alias a ON a.tally_item_name=f.tally_item_name AND a.source_system='tally';
CREATE VIEW public.v_inv_snapshot_union AS
 SELECT 'rm_ready'::text AS source, as_of_date, tally_item_name, qty_value FROM tally_rm_stock_snapshot
 UNION ALL SELECT 'rm_rms'::text, as_of_date, tally_item_name, qty_value FROM tally_rm_rms_stock_snapshot
 UNION ALL SELECT 'plm'::text, as_of_date, tally_item_name, qty_value FROM tally_plm_stock_snapshot
 UNION ALL SELECT 'fuel'::text, as_of_date, tally_item_name, qty_value FROM tally_fuel_stock_snapshot
 UNION ALL SELECT 'consumables'::text, as_of_date, tally_item_name, qty_value FROM tally_consumables_stock_snapshot;
CREATE VIEW public.v_tally_stock_items_distinct AS
 SELECT 'rm'::text AS source_kind, tally_item_name, min(as_of_date) AS first_seen, max(as_of_date) AS last_seen FROM tally_rm_stock_snapshot GROUP BY tally_item_name
 UNION ALL SELECT 'plm'::text, tally_item_name, min(as_of_date), max(as_of_date) FROM tally_plm_stock_snapshot GROUP BY tally_item_name
 UNION ALL SELECT 'consumable'::text, tally_item_name, min(as_of_date), max(as_of_date) FROM tally_consumables_stock_snapshot GROUP BY tally_item_name
 UNION ALL SELECT 'fuel'::text, tally_item_name, min(as_of_date), max(as_of_date) FROM tally_fuel_stock_snapshot GROUP BY tally_item_name;
CREATE VIEW public.v_item_consumption_consumables_monthly WITH (security_invoker=true) AS
 WITH base AS (
   SELECT t.month_start_date, t.fy_start_date, t.month_label, t.tally_item_name, t.out_qty_value, a.inv_stock_item_id
   FROM (tally_consumables_monthly_snapshot t
     JOIN inv_stock_item_alias a ON (((a.tally_item_name = t.tally_item_name) AND (a.source_system = 'tally'::text) AND (a.inv_stock_item_id IS NOT NULL) AND (COALESCE(a.status, 'unmapped'::text) <> 'ignored'::text)))))
 SELECT s.id AS inv_stock_item_id, s.code, s.name, cm.category_id, cat.code AS category_code, cat.label AS category_label, cm.subcategory_id, subcat.code AS subcategory_code, subcat.label AS subcategory_label,
    cm.group_id, grp.code AS group_code, grp.label AS group_label, cm.subgroup_id, sgr.code AS subgroup_code, sgr.label AS subgroup_label,
    CASE WHEN (grp.id = 40) THEN 'fuel'::text ELSE 'consumable'::text END AS source_kind,
    b.fy_start_date, b.month_start_date, b.month_label, (0)::numeric AS rm_pm_issue_qty, sum(b.out_qty_value) AS consumable_out_qty
   FROM ((((((base b JOIN inv_stock_item s ON ((s.id = b.inv_stock_item_id)))
     LEFT JOIN inv_stock_item_class_map cm ON ((cm.stock_item_id = s.id))) LEFT JOIN inv_class_category cat ON ((cat.id = cm.category_id)))
     LEFT JOIN inv_class_subcategory subcat ON ((subcat.id = cm.subcategory_id))) LEFT JOIN inv_class_group grp ON ((grp.id = cm.group_id))) LEFT JOIN inv_class_subgroup sgr ON ((sgr.id = cm.subgroup_id)))
  GROUP BY s.id, s.code, s.name, cm.category_id, cat.code, cat.label, cm.subcategory_id, subcat.code, subcat.label, cm.group_id, grp.code, grp.label, cm.subgroup_id, sgr.code, sgr.label,
    CASE WHEN (grp.id = 40) THEN 'fuel'::text ELSE 'consumable'::text END, b.fy_start_date, b.month_start_date, b.month_label;
CREATE VIEW public.v_item_consumption_monthly_by_item AS
 SELECT inv_stock_item_id, source_kind, month_start_date, consumable_out_qty AS total_consumed_qty FROM public.v_item_consumption_consumables_monthly;

-- dependent functions (anchor text as in production; bodies converted to CRLF below) -------------------------------------------------------
CREATE FUNCTION public.compute_idempotency_key(p_job_type text, p_params jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
 SELECT CASE p_job_type
   WHEN 'FETCH_XML' THEN 'fetch:' || coalesce(p_params->>'save_key','?')
   WHEN 'PARSE_FUEL_STOCK_SNAPSHOT'
     THEN 'fuel_stock:'
          || coalesce(p_params->>'as_of_date','?')
   WHEN 'PARSE_CONSUMABLES_STOCK_SNAPSHOT'
     THEN 'cons_stock:'
          || coalesce(p_params->>'as_of_date','?')
   WHEN 'PARSE_CONSUMABLES_MONTHLY'
     THEN 'cons_monthly:'
          || coalesce(p_params->>'fy_start_date','?')
          || '|' || coalesce(p_params->>'item_name','?')
   ELSE p_job_type || ':' || md5(coalesce(p_params::text,''))
 END
$f$;
CREATE FUNCTION public.etl_jobs_fill_key() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN NEW.idempotency_key := public.compute_idempotency_key(NEW.job_type,NEW.params); RETURN NEW; END $f$;
CREATE TRIGGER etl_jobs_bi_fill_idem_and_stagger BEFORE INSERT ON public.etl_jobs FOR EACH ROW EXECUTE FUNCTION public.etl_jobs_fill_key();
CREATE FUNCTION public.rpc_enqueue_job(p_job_type text, p_params jsonb, p_priority integer DEFAULT 5) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE v_id bigint;
BEGIN
  IF p_job_type <> ALL (ARRAY['FETCH_XML','PARSE_FUEL_STOCK_SNAPSHOT','PARSE_CONSUMABLES_STOCK_SNAPSHOT',
        'PARSE_CONSUMABLES_MONTHLY','CLEAN_STORAGE']) THEN RAISE EXCEPTION 'job type not allowed'; END IF;
  INSERT INTO etl_jobs(job_type,params,priority) VALUES (p_job_type,p_params,p_priority) RETURNING id INTO v_id; RETURN v_id;
END $f$;
CREATE FUNCTION public.enqueue_daily_fuel_snapshot_jobs(p_date date, p_company text) RETURNS void LANGUAGE sql AS $f$ SELECT 1 $f$;
CREATE FUNCTION public.enqueue_daily_consumables_snapshot_jobs(p_date date, p_company text) RETURNS void LANGUAGE sql AS $f$ SELECT 1 $f$;
CREATE FUNCTION public.enqueue_consumables_monthly_jobs(p_date date, p_company text) RETURNS void LANGUAGE sql AS $f$ SELECT 1 $f$;
GRANT EXECUTE ON FUNCTION public.enqueue_daily_fuel_snapshot_jobs(date,text), public.enqueue_daily_consumables_snapshot_jobs(date,text), public.enqueue_consumables_monthly_jobs(date,text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.enqueue_daily_fuel_snapshot_jobs(date,text), public.enqueue_daily_consumables_snapshot_jobs(date,text), public.enqueue_consumables_monthly_jobs(date,text) FROM PUBLIC, anon;
CREATE FUNCTION public.enqueue_all_daily_heavy(p_date date, p_company text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM public.enqueue_daily_fuel_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_consumables_snapshot_jobs(p_date, p_company);
  PERFORM 1;
END $f$;
CREATE FUNCTION public.enqueue_all_daily_light(p_date date, p_company text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM public.enqueue_daily_fuel_snapshot_jobs(p_date, p_company);
  PERFORM public.enqueue_daily_consumables_snapshot_jobs(p_date, p_company);
END $f$;
CREATE FUNCTION public.rpc_run_master_aggregator(p_date date, p_company text) RETURNS void LANGUAGE plpgsql AS $f$
begin
  perform enqueue_daily_fuel_snapshot_jobs(p_date, p_company);
  perform enqueue_daily_consumables_snapshot_jobs(p_date, p_company);
end $f$;
CREATE FUNCTION public.get_mis_inventory_scope_analytics(a text,b text,c text,d bigint,e bigint,f bigint) RETURNS jsonb LANGUAGE sql STABLE AS $f$
 WITH dates(source_kind,d) AS (SELECT 'rm',max(as_of_date) FROM public.tally_rm_stock_snapshot UNION ALL SELECT 'plm',max(as_of_date) FROM public.tally_plm_stock_snapshot UNION ALL SELECT 'consumable',max(as_of_date) FROM public.tally_consumables_stock_snapshot UNION ALL SELECT 'fuel',max(as_of_date) FROM public.tally_fuel_stock_snapshot)
 SELECT jsonb_object_agg(source_kind,d) FROM dates
$f$;
CREATE FUNCTION app_private.ei_alerts_reporting_signals(p_now timestamptz) RETURNS jsonb LANGUAGE sql STABLE AS $f$
 SELECT jsonb_build_object('a',(SELECT count(*) FROM public.etl_jobs WHERE job_type IN ('PARSE_CONSUMABLES_STOCK_SNAPSHOT','PARSE_FUEL_STOCK_SNAPSHOT') AND status='done'),
                           'b',(SELECT count(*) FROM public.etl_jobs WHERE job_type IN ('PARSE_CONSUMABLES_STOCK_SNAPSHOT','PARSE_FUEL_STOCK_SNAPSHOT') AND status='failed'))
$f$;
CREATE FUNCTION public.proc_pec_s5_unified_plan(a date,b date,c integer,d text,e text,f boolean) RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '{"fixture":"planner"}'::jsonb $f$;
CREATE FUNCTION public.build_preset_jobs(p_preset text, p_ctx jsonb) RETURNS SETOF public.job_spec LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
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
    return next ('FETCH_XML', jsonb_build_object('request_path', req_path, 'save_key', save_key))::public.job_spec;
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
  if p_preset = 'purchase' then
    return next ('FETCH_XML', jsonb_build_object('save_key','raw/purchase.xml'))::public.job_spec;
    return;
  end if;
  return;
end $f$;
-- production stores these bodies with CRLF line endings; reproduce that so every anchor is exercised against CRLF text
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p WHERE p.proname IN ('build_preset_jobs','enqueue_all_daily_heavy','enqueue_all_daily_light','rpc_run_master_aggregator','rpc_enqueue_job','compute_idempotency_key') AND p.pronamespace='public'::regnamespace LOOP
  EXECUTE regexp_replace(replace(pg_get_functiondef(r.sig),E'\r\n',E'\n'),E'\n',E'\r\n','g');
 END LOOP;
END $$;
-- production-like function ACLs on the callers
REVOKE EXECUTE ON FUNCTION public.enqueue_all_daily_heavy(date,text), public.enqueue_all_daily_light(date,text), public.rpc_run_master_aggregator(date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enqueue_all_daily_heavy(date,text), public.enqueue_all_daily_light(date,text), public.rpc_run_master_aggregator(date,text) TO authenticated, service_role;

-- ---- data: one FY of production-shaped history ----------------------------------------------------------------------------------------------
INSERT INTO public.inv_uom VALUES (1,'Kg'),(2,'Nos'),(3,'Ltr');
INSERT INTO public.inv_class_category VALUES (5,'IND','Indirect');
INSERT INTO public.inv_class_group VALUES (40,'FUEL','Fuel'),(41,'GEN','General');
INSERT INTO public.inv_stock_item(id,code,name,default_uom_id) VALUES (1,'C1','Cotton Waste',1),(2,'C2','Gloves',2),(3,'F1','Diesel',3),(4,'F2','Firewood',1),(5,'C3','Tape Roll',2);
INSERT INTO public.inv_stock_item_alias SELECT id,name,'tally','mapped' FROM public.inv_stock_item;
INSERT INTO public.inv_stock_item_class_map VALUES (1,5,NULL,41,NULL),(2,5,NULL,41,NULL),(3,5,NULL,40,NULL),(4,5,NULL,40,NULL),(5,5,NULL,41,NULL);
INSERT INTO public.v_inv_stock_item_with_class SELECT id,5,true,NULL FROM public.inv_stock_item;
INSERT INTO public.tally_consumables_stock_snapshot(as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at) VALUES
 ('2026-12-21','Cotton Waste',12.5,40.00,'raw/2026-12-21/consumables_stock_and_rate.xml','2026-12-21 10:00+05:30'),
 ('2026-12-21','Gloves',0,12.00,'raw/2026-12-21/consumables_stock_and_rate.xml','2026-12-21 10:00+05:30'),
 ('2026-12-21','Tape Roll',-1,5.00,'raw/2026-12-21/consumables_stock_and_rate.xml','2026-12-21 10:00+05:30'),
 ('2026-12-22','Cotton Waste',11,40.00,'raw/2026-12-22/consumables_stock_and_rate.xml','2026-12-22 10:00+05:30'),
 ('2026-12-22','Gloves',30,12.00,'raw/2026-12-22/consumables_stock_and_rate.xml','2026-12-22 10:00+05:30');
INSERT INTO public.tally_fuel_stock_snapshot(as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at) VALUES
 ('2026-12-21','Diesel',500,90.00,'raw/2026-12-21/fuel_items_stock_and_rate.xml','2026-12-21 10:01+05:30'),
 ('2026-12-22','Diesel',480,90.00,'raw/2026-12-22/fuel_items_stock_and_rate.xml','2026-12-22 10:01+05:30'),
 ('2026-12-22','Firewood',100,6.00,'raw/2026-12-22/fuel_items_stock_and_rate.xml','2026-12-22 10:01+05:30');
INSERT INTO public.tally_consumables_monthly_snapshot(fy_start_date,month_start_date,month_label,tally_item_name,source_key,group_name,out_qty_value,in_qty_value,inserted_at)
 SELECT '2025-04-01',g::date,to_char(g,'Mon YYYY'),n.name,'raw/legacy.xml',n.grp,CASE WHEN g<'2026-03-01' THEN 5 ELSE 0 END,0,
        CASE WHEN g<'2026-03-01' THEN (g+interval '1 month 2 days') AT TIME ZONE 'Asia/Kolkata' ELSE '2025-04-06 09:00+05:30' END
 FROM generate_series('2025-04-01'::timestamp,'2026-03-01'::timestamp,interval '1 month') g,
      (VALUES ('Cotton Waste','PLM Consumable'),('Gloves','PLM Consumable'),('Firewood','RM Consumable')) n(name,grp);
