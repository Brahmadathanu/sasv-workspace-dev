-- Production-shaped pre-image of the IND canonical cutover, loaded INTO the evidence-correction chain fixture (disposable only).
-- Replaces the candidate-acceptance stand-ins of the same names with the production tables/views/functions the cutover guard pins:
--   * the 5 production view definitions (pg_get_viewdef text read from production, md5 verified by the cutover's own guard);
--   * the 11 production function bodies verbatim (production-functions-641.sql, CRLF, md5 verified by the guard).
-- The planner and the two candidate IND functions are NOT touched: they are exactly what the candidate migration installed.
DROP VIEW IF EXISTS public.v_item_consumption_monthly_by_item CASCADE;
DROP TABLE IF EXISTS public.v_stock_current_by_item, public.v_inv_stock_item_with_class, public.inv_stock_item_alias, public.tally_consumables_monthly_snapshot,
  public.tally_consumables_stock_snapshot, public.tally_fuel_stock_snapshot, public.tally_plm_stock_snapshot, public.tally_rm_stock_snapshot CASCADE;
DROP FUNCTION IF EXISTS public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint);
ALTER TABLE public.inv_stock_item ADD COLUMN IF NOT EXISTS code text;
GRANT USAGE ON SCHEMA public, app_private TO service_role, authenticated, anon;
ALTER ROLE service_role BYPASSRLS;

CREATE TYPE public.job_spec AS (job_type text, params jsonb);
CREATE TABLE public.etl_jobs(id bigserial PRIMARY KEY, job_type text NOT NULL, params jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'queued',
  priority integer NOT NULL DEFAULT 5, created_at timestamptz NOT NULL DEFAULT now(), idempotency_key text, finished_at timestamptz);
CREATE SCHEMA IF NOT EXISTS cron;
CREATE TABLE IF NOT EXISTS cron.job(jobid bigint, jobname text);
CREATE TABLE IF NOT EXISTS cron.job_run_details(jobid bigint, runid bigint, status text, end_time timestamptz);
CREATE TABLE IF NOT EXISTS public.sku_stock_snapshot(as_of_date date);
CREATE TABLE IF NOT EXISTS public.tally_group_outstanding_snapshot(as_of_date date, group_name text);
CREATE TABLE IF NOT EXISTS public.forecast_run(module_slot text, status text, closed_at timestamptz);
CREATE UNIQUE INDEX etl_jobs_idemp_key_unique ON public.etl_jobs(idempotency_key) WHERE idempotency_key IS NOT NULL;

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
CREATE TABLE public.tally_rm_stock_snapshot(id bigint, as_of_date date, tally_item_name text, qty_value numeric, rate_value numeric, source_key text, inserted_at timestamptz);
CREATE TABLE public.tally_rm_rms_stock_snapshot(as_of_date date, tally_item_name text, qty_value numeric);
CREATE TABLE public.tally_plm_stock_snapshot(id bigint, as_of_date date, tally_item_name text, qty_value numeric, rate_value numeric, source_key text, inserted_at timestamptz);
CREATE TABLE public.tally_rm_pm_issues_snapshot(voucher_date date, material_item_name text, material_qty_value numeric);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',t||'_authenticated_read',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)',t||'_etl_admin_write',t);
  EXECUTE format('CREATE POLICY external_reviewer_quarantine ON public.%I AS RESTRICTIVE FOR ALL USING (true)',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated',t);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
  EXECUTE format('GRANT ALL ON SEQUENCE public.%I TO anon, authenticated, service_role',t||'_id_seq');
 END LOOP;
END $$;

CREATE TABLE public.inv_stock_item_alias(inv_stock_item_id bigint, tally_item_name text, source_system text, status text, source_kind text, alias_key text);
CREATE FUNCTION public.normalise_alias_key(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT lower(regexp_replace(btrim(t),'\s+',' ','g')) $f$;
CREATE TABLE public.inv_class_category(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_class_subcategory(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_class_group(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_class_subgroup(id bigint PRIMARY KEY, code text, label text);
CREATE TABLE public.inv_stock_item_class_map(stock_item_id bigint, category_id bigint, subcategory_id bigint, group_id bigint, subgroup_id bigint);
CREATE TABLE public.v_inv_stock_item_with_class(stock_item_id bigint, code text, name text, category_id bigint, category_code text, category_label text, subcategory_id bigint,
  subcategory_code text, subcategory_label text, group_id bigint, group_code text, group_label text, subgroup_id bigint, subgroup_code text, subgroup_label text, active boolean);
CREATE FUNCTION app_private.ei_read_material_stock() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;

-- the production view definitions, text as pg_get_viewdef returns it
\ir production-views-641.sql
\ir production-functions-641.sql
