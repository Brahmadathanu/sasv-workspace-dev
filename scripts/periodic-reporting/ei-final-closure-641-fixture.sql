-- Disposable PRE-IMAGE fixture for the EI final closure traded-product candidate (#641). Fixture only: never run against production.
-- Reproduces, at the level the candidate touches, the live master-data objects: products/SKUs, governed writers, activation helpers,
-- manufacturing tables, alias/stock tables, resolver views and a reduced stock_checker_query that carries the exact patch anchors.
-- The harness loads ei-final-closure-641-fixture-stockchecker.sql through `sed 's/$/\r/'` so the anchor line breaks match production CRLF.
\set ON_ERROR_STOP on
SELECT 'EI_FINAL_CLOSURE_FIXTURE_START' AS notice;
DO $$ BEGIN
 IF current_database() !~ 'fixture|final_closure|postgres' THEN RAISE EXCEPTION 'refusing to run outside a disposable database'; END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth; CREATE SCHEMA IF NOT EXISTS app_private; CREATE SCHEMA IF NOT EXISTS costing;
GRANT USAGE ON SCHEMA public, auth, costing TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.fixture_permissions(uid uuid, module text, can_edit boolean);
CREATE FUNCTION public.require_permission(p_module text, p_edit boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.fixture_permissions f WHERE f.uid = auth.uid() AND f.module = p_module AND (f.can_edit OR NOT p_edit)) THEN
  RAISE EXCEPTION 'permission denied for %', p_module USING ERRCODE = '42501';
 END IF;
END $$;
-- production definitions (verbatim semantics) ------------------------------------------------------------------------------------
CREATE FUNCTION public.normalize_key(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $$
 select lower(regexp_replace(translate(btrim(p),'–—−‐-‒﹘﹣⸺⸻','----------'),'\s+',' ','g')) $$;
CREATE FUNCTION public.f_norm_key(input_text text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO 'pg_catalog','public','pg_temp' AS $$
 select nullif(lower(trim(regexp_replace(regexp_replace(replace(replace(coalesce(input_text,''),chr(160),' '),chr(65279),''),'[[:cntrl:]]+',' ','g'),'\s+',' ','g'))),'') $$;
CREATE TABLE public.sub_groups(id serial PRIMARY KEY, product_group_id int, sub_group_name text);
CREATE TABLE public.categories(id int PRIMARY KEY, category_name text);
CREATE TABLE public.sub_categories(id int PRIMARY KEY, category_id int, subcategory_name text);
CREATE TABLE public.product_groups(id int PRIMARY KEY, sub_category_id int, group_name text);
CREATE VIEW public.user_permissions_canonical AS SELECT uid AS user_id, module AS target, true AS can_view, can_edit FROM public.fixture_permissions;
CREATE TABLE public.season_profile(id serial PRIMARY KEY);
CREATE TABLE public.products(
 id serial PRIMARY KEY, item text NOT NULL, sub_group_id int NOT NULL REFERENCES public.sub_groups(id), malayalam_name text, status text NOT NULL,
 uom_base text, conversion_to_base numeric, is_seasonal boolean DEFAULT false, is_llt boolean DEFAULT false,
 manufacture_lead_time_months int, season_profile_id int, is_pto boolean NOT NULL DEFAULT false);
CREATE TABLE public.product_skus(
 id bigserial PRIMARY KEY, product_id bigint NOT NULL REFERENCES public.products(id), pack_size numeric NOT NULL, uom text NOT NULL,
 is_active boolean NOT NULL DEFAULT false, is_sample boolean NOT NULL DEFAULT false, price_list_ik boolean NOT NULL DEFAULT false, price_list_ok boolean NOT NULL DEFAULT false,
 CONSTRAINT sku_product_skus_product_id_pack_size_uom_key UNIQUE (product_id, pack_size, uom));
CREATE TABLE public.product_master_audit(id bigserial PRIMARY KEY, product_id int NOT NULL REFERENCES public.products(id), event_type text NOT NULL
 CHECK (event_type IN ('CREATE','UPDATE','ACTIVATE','DEACTIVATE')), old_snapshot jsonb, new_snapshot jsonb, reason text NOT NULL CHECK (btrim(reason) <> ''),
 approval_reference text, actor_user_id uuid, event_at timestamptz DEFAULT now(), CHECK (event_type <> 'CREATE' OR old_snapshot IS NULL));
CREATE TABLE public.product_sku_master_audit(id bigserial PRIMARY KEY, sku_id bigint, product_id bigint, event_type text, old_snapshot jsonb, new_snapshot jsonb, reason text, approval_reference text, actor_user_id uuid);
-- pre-image governed writers (signature-faithful stubs; the candidate drops and recreates them, guard block is stripped for fixtures)
CREATE FUNCTION public.rpc_create_product(p_item text,p_sub_group_id integer,p_malayalam_name text,p_status text,p_uom_base text,p_conversion_to_base numeric,p_is_seasonal boolean,p_is_llt boolean,p_manufacture_lead_time_months integer,p_season_profile_id integer,p_is_pto boolean,p_reason text,p_approval_reference text DEFAULT NULL)
 RETURNS TABLE(product_id integer,item text,sub_group_id integer,malayalam_name text,status text,uom_base text,conversion_to_base numeric,is_seasonal boolean,is_llt boolean,manufacture_lead_time_months integer,season_profile_id integer,is_pto boolean)
 LANGUAGE sql SECURITY DEFINER AS $$ SELECT NULL::integer,NULL::text,NULL::integer,NULL::text,NULL::text,NULL::text,NULL::numeric,NULL::boolean,NULL::boolean,NULL::integer,NULL::integer,NULL::boolean WHERE false $$;
CREATE FUNCTION public.rpc_update_product(p_product_id integer,p_item text,p_sub_group_id integer,p_malayalam_name text,p_status text,p_uom_base text,p_conversion_to_base numeric,p_is_seasonal boolean,p_is_llt boolean,p_manufacture_lead_time_months integer,p_season_profile_id integer,p_is_pto boolean,p_reason text,p_approval_reference text DEFAULT NULL)
 RETURNS TABLE(product_id integer,item text,sub_group_id integer,malayalam_name text,status text,uom_base text,conversion_to_base numeric,is_seasonal boolean,is_llt boolean,manufacture_lead_time_months integer,season_profile_id integer,is_pto boolean,audit_event_type text)
 LANGUAGE sql SECURITY DEFINER AS $$ SELECT NULL::integer,NULL::text,NULL::integer,NULL::text,NULL::text,NULL::text,NULL::numeric,NULL::boolean,NULL::boolean,NULL::integer,NULL::integer,NULL::boolean,NULL::text WHERE false $$;
REVOKE ALL ON FUNCTION public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_update_product(integer,text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_update_product(integer,text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text) TO authenticated, service_role;
-- SKU writers and the production activation trigger chain (the candidate must not change any of these)
CREATE FUNCTION public.fn_guard_active_sku_requires_active_product() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
declare v_product_status text;
begin
 if new.is_active is not true then return new; end if;
 select p.status into v_product_status from public.products p where p.id = new.product_id;
 if not found then raise exception 'Cannot activate SKU: product % does not exist.', new.product_id; end if;
 if v_product_status is distinct from 'Active' then raise exception 'Cannot activate SKU for inactive product %.', new.product_id; end if;
 return new; end $$;
CREATE TRIGGER trg_active_sku_requires_active_product BEFORE INSERT OR UPDATE OF product_id, is_active ON public.product_skus FOR EACH ROW EXECUTE FUNCTION public.fn_guard_active_sku_requires_active_product();
CREATE FUNCTION public.fn_guard_sku_activation_completeness() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','costing','pg_temp' AS $$
declare v_chk jsonb; v_list text;
begin
 if new.is_active is not true then return new; end if;
 if tg_op = 'UPDATE' and old.is_active is true then return new; end if;
 v_chk := costing.fn_sku_activation_missing_items(new.id, new.product_id);
 if jsonb_array_length(v_chk->'missing') > 0 then
  select string_agg((m->>'label') || ' (' || (m->>'where') || ')', '; ') into v_list from jsonb_array_elements(v_chk->'missing') m;
  raise exception using errcode='P0001', message=format('Cannot activate SKU %s: missing %s. Fill these in, then activate again.', new.id, v_list), detail=v_chk::text;
 end if; return new; end $$;
CREATE TRIGGER trg_sku_activation_completeness_guard BEFORE INSERT OR UPDATE OF is_active, product_id ON public.product_skus FOR EACH ROW EXECUTE FUNCTION public.fn_guard_sku_activation_completeness();
CREATE FUNCTION public.rpc_create_product_sku(p_product_id bigint,p_pack_size numeric,p_uom text,p_is_active boolean,p_is_sample boolean,p_reason text,p_approval_reference text DEFAULT NULL)
 RETURNS TABLE(sku_id bigint,product_id bigint,pack_size numeric,uom text,is_active boolean,is_sample boolean) LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
declare v public.product_skus%rowtype;
begin
 perform public.require_permission('module:manage-products', true);
 if p_pack_size is null or p_pack_size <= 0 then raise exception 'SKU pack size must be greater than zero'; end if;
 if btrim(coalesce(p_uom,'')) = '' then raise exception 'SKU UOM is required'; end if;
 insert into public.product_skus(product_id,pack_size,uom,is_active,is_sample) values (p_product_id,p_pack_size,btrim(p_uom),coalesce(p_is_active,false),coalesce(p_is_sample,false)) returning * into v;
 return query select v.id,v.product_id,v.pack_size,v.uom,v.is_active,v.is_sample; end $$;
CREATE FUNCTION public.rpc_set_product_sku_active(p_sku_id bigint,p_is_active boolean,p_reason text,p_approval_reference text DEFAULT NULL)
 RETURNS TABLE(sku_id bigint,product_id bigint,pack_size numeric,uom text,is_active boolean,is_sample boolean,audit_event_type text) LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
declare v public.product_skus%rowtype; c jsonb;
begin
 perform public.require_permission('module:manage-products', true);
 select * into v from public.product_skus where id=p_sku_id for update;
 if p_is_active then c := costing.fn_sku_activation_missing_items(p_sku_id, v.product_id);
  if jsonb_array_length(c->'missing') > 0 then raise exception using errcode='P0001', message='This SKU cannot be made active yet.', detail=c::text; end if; end if;
 update public.product_skus set is_active=p_is_active where id=p_sku_id returning * into v;
 return query select v.id,v.product_id,v.pack_size,v.uom,v.is_active,v.is_sample,case when p_is_active then 'ACTIVATE' else 'DEACTIVATE' end; end $$;
GRANT EXECUTE ON FUNCTION public.rpc_create_product_sku(bigint,numeric,text,boolean,boolean,text,text), public.rpc_set_product_sku_active(bigint,boolean,text,text) TO authenticated, service_role;
-- costing helpers used by the activation check (stubs driven by fixture tables so manufacture controls can pass or fail)
CREATE TABLE costing.cost_periods(period_start date, valuation_date date);
INSERT INTO costing.cost_periods VALUES ('2026-12-01','2026-12-31');
CREATE TABLE public.fixture_activation_ready(sku_id bigint, pm_bom boolean DEFAULT false, batch_size boolean DEFAULT false, route boolean DEFAULT false, mrp boolean DEFAULT false, selling boolean DEFAULT false);
CREATE FUNCTION public.plm_sku_bom_revision_as_of(p_sku bigint, p_d date) RETURNS TABLE(id bigint) LANGUAGE sql STABLE AS $$ SELECT 1::bigint WHERE EXISTS (SELECT 1 FROM public.fixture_activation_ready WHERE sku_id=p_sku AND pm_bom) $$;
CREATE TABLE public.production_batch_size_ref(id bigserial PRIMARY KEY, product_id bigint NOT NULL, is_active boolean DEFAULT true, effective_from date, effective_to date);
CREATE FUNCTION costing.fn_resolve_route_family_for_product(p int, d date) RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT 1::bigint WHERE EXISTS (SELECT 1 FROM public.fixture_activation_ready r JOIN public.product_skus s ON s.id=r.sku_id WHERE s.product_id=p AND r.route) $$;
CREATE FUNCTION costing.fn_validate_effective_product_process_route(p int, d date) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('valid', EXISTS (SELECT 1 FROM public.fixture_activation_ready r JOIN public.product_skus s ON s.id=r.sku_id WHERE s.product_id=p AND r.route)) $$;
CREATE TABLE costing.production_route_family_route(route_family_id bigint, archived_at timestamptz, status text, effective_from date, effective_to date);
INSERT INTO costing.production_route_family_route VALUES (1,NULL,'APPROVED','2020-01-01',NULL);
CREATE FUNCTION costing.fn_resolve_sku_mrp_as_of(p bigint, d date) RETURNS TABLE(resolution_status text) LANGUAGE sql STABLE AS $$ SELECT CASE WHEN EXISTS (SELECT 1 FROM public.fixture_activation_ready WHERE sku_id=p AND mrp) THEN 'RESOLVED' ELSE 'MISSING' END $$;
CREATE FUNCTION costing.fn_resolve_sku_selling_price_policy_as_of(p bigint, d date) RETURNS TABLE(resolution_status text) LANGUAGE sql STABLE AS $$ SELECT CASE WHEN EXISTS (SELECT 1 FROM public.fixture_activation_ready WHERE sku_id=p AND selling) THEN 'RESOLVED' ELSE 'MISSING' END $$;
CREATE FUNCTION costing.fn_sku_activation_missing_items(p_sku_id bigint, p_product_id bigint DEFAULT NULL::bigint) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'costing','public','pg_temp' AS $function$
declare v_product_id bigint; v_period date; v_val date; v_missing jsonb := '[]'::jsonb; v_family bigint; v_valid jsonb;
begin
  v_product_id := coalesce(p_product_id, (select s.product_id from public.product_skus s where s.id = p_sku_id));
  if v_product_id is null then raise exception 'SKU % not found', p_sku_id; end if;
  select cp.period_start, cp.valuation_date into v_period, v_val from costing.cost_periods cp order by cp.period_start desc limit 1;
  v_val := greatest(coalesce(v_val, current_date), (now() at time zone 'Asia/Kolkata')::date);
  if not exists (select 1 from public.plm_sku_bom_revision_as_of(p_sku_id, v_val) b where b.id is not null) then
    v_missing := v_missing || jsonb_build_object('code','PM_BOM_REVISION','label','Approved packing-material BOM','where','PM BOM Manager'); end if;
  if not exists (select 1 from public.production_batch_size_ref b where b.product_id = v_product_id and b.is_active and b.effective_from <= v_val and (b.effective_to is null or b.effective_to >= v_val)) then
    v_missing := v_missing || jsonb_build_object('code','BATCH_SIZE_REFERENCE','label','Batch size reference','where','Batch Sizes (Supply / Batch Plan)'); end if;
  v_family := costing.fn_resolve_route_family_for_product(v_product_id::int, v_val);
  v_valid  := costing.fn_validate_effective_product_process_route(v_product_id::int, v_val);
  if v_family is null or not exists (select 1 from costing.production_route_family_route r where r.route_family_id = v_family and r.archived_at is null and r.status = 'APPROVED' and r.effective_from <= v_val and (r.effective_to is null or r.effective_to >= v_val))
     or not coalesce((v_valid->>'valid')::boolean, false) then
    v_missing := v_missing || jsonb_build_object('code','MANUFACTURING_ROUTE','label','Production route','where','Production Route Manager'); end if;
  if coalesce((select m.resolution_status from costing.fn_resolve_sku_mrp_as_of(p_sku_id, v_val) m limit 1), '') <> 'RESOLVED' then
    v_missing := v_missing || jsonb_build_object('code','MRP_POLICY','label','MRP policy','where','Pricing Policy Manager > MRP'); end if;
  if coalesce((select x.resolution_status from costing.fn_resolve_sku_selling_price_policy_as_of(p_sku_id, v_val) x limit 1), '') <> 'RESOLVED' then
    v_missing := v_missing || jsonb_build_object('code','SELLING_PRICE_POLICY','label','Selling price / GST policy','where','Pricing Policy Manager > Selling & scheme policies'); end if;
  return jsonb_build_object('sku_id', p_sku_id, 'period_start', v_period, 'as_of_date', v_val, 'missing', v_missing);
end $function$;
-- manufacturing tables (keys only; real tables carry many more columns the candidate never touches)
CREATE TABLE public.bmr_details(id bigserial PRIMARY KEY, product_id bigint NOT NULL);
CREATE TABLE public.manual_plan_lines(id bigserial PRIMARY KEY, product_id bigint NOT NULL);
CREATE TABLE public.production_qty_overrides(id bigserial PRIMARY KEY, product_id bigint NOT NULL, month_start date, delta_units numeric, is_active boolean DEFAULT true);
CREATE TABLE public.rm_bom_header(id bigserial PRIMARY KEY, product_id bigint NOT NULL);
CREATE TABLE public.plm_bom_header(id bigserial PRIMARY KEY, sku_id bigint NOT NULL);
CREATE TABLE public.batch_plan_lines(id bigserial PRIMARY KEY, product_id bigint NOT NULL);
CREATE TABLE public.batch_plan_batches(id bigserial PRIMARY KEY, product_id bigint NOT NULL);
CREATE TABLE public.mrp_plm_fill_plan_monthly(id bigserial PRIMARY KEY, sku_id bigint NOT NULL, product_id bigint);
CREATE TABLE costing.product_process_route(id bigserial PRIMARY KEY, product_id integer NOT NULL);
CREATE TABLE costing.production_route_family_product_map(id bigserial PRIMARY KEY, product_id integer NOT NULL);
CREATE TABLE costing.sku_manufacturing_cop_snapshot(id bigserial PRIMARY KEY, sku_id bigint, product_id bigint);
-- batch planning source chain: production view text is the live definition shape (WHERE EXISTS active product + active SKU)
CREATE TABLE public.fixture_bulk(product_id bigint, month_start date, need_qty numeric, preferred_batch_size numeric, min_batch_size numeric, max_batch_size numeric, need_after_carry numeric, adjusted_bulk_to_make numeric, carry_to_next numeric, needs_batch_ref boolean, source_rule text);
CREATE VIEW public.v_product_bulk_consolidated AS SELECT * FROM public.fixture_bulk;
CREATE VIEW public.v_product_bulk_consolidated_effective AS
 WITH c AS (SELECT v.product_id, v.month_start, v.need_qty, v.preferred_batch_size, v.min_batch_size, v.max_batch_size, v.need_after_carry, v.adjusted_bulk_to_make, v.carry_to_next, v.needs_batch_ref AS needs_base_qty, v.source_rule FROM v_product_bulk_consolidated v),
 ov AS (SELECT o.product_id, o.month_start, sum(o.delta_units) AS override_delta FROM production_qty_overrides o WHERE (o.is_active = true) GROUP BY o.product_id, o.month_start)
 SELECT c.product_id, c.month_start, c.need_qty, c.preferred_batch_size, c.min_batch_size, c.max_batch_size, c.need_after_carry, c.adjusted_bulk_to_make AS planned_make_qty,
  COALESCE(ov.override_delta, (0)::numeric) AS override_delta, GREATEST((0)::numeric, (c.adjusted_bulk_to_make + COALESCE(ov.override_delta, (0)::numeric))) AS final_make_qty, c.carry_to_next, c.needs_base_qty, c.source_rule
 FROM (c LEFT JOIN ov ON (((ov.product_id = c.product_id) AND (ov.month_start = c.month_start))))
 WHERE (EXISTS ( SELECT 1 FROM (products product JOIN product_skus sku ON ((sku.product_id = product.id))) WHERE ((product.id = c.product_id) AND (product.status = 'Active'::text) AND (sku.is_active IS TRUE))))
 ORDER BY c.product_id, c.month_start;
-- aliases, godowns, stock source, resolver views (live pre-image text) and snapshot publication
CREATE TABLE public.godowns(id serial PRIMARY KEY, code text UNIQUE, region_id int);
CREATE TABLE public.godown_aliases(alias_text text, alias_key text PRIMARY KEY GENERATED ALWAYS AS (lower(btrim(alias_text))) STORED, godown_id int REFERENCES public.godowns(id));
CREATE TABLE public.sku_aliases(alias_text text NOT NULL, alias_key text PRIMARY KEY GENERATED ALWAYS AS (lower(btrim(alias_text))) STORED, sku_id int NOT NULL REFERENCES public.product_skus(id), note text, created_at timestamptz DEFAULT now());
CREATE TABLE public.tally_stock_by_name(id bigserial PRIMARY KEY, as_of_date date, godown_label text, tally_item_name text, qty_units numeric, source_key text, inserted_at timestamptz DEFAULT now(), stock_rate numeric, stock_value numeric,
 CONSTRAINT tally_stock_by_name_uniq UNIQUE (as_of_date, godown_label, tally_item_name));
CREATE TABLE public.sku_stock_snapshot(sku_id int REFERENCES public.product_skus(id) ON DELETE CASCADE, godown_id int REFERENCES public.godowns(id), qty_units numeric, as_of_date date, stock_value numeric, stock_rate numeric, PRIMARY KEY (sku_id, godown_id, as_of_date));
CREATE VIEW public.v_stock_to_ids AS
 SELECT s.as_of_date, s.godown_label, s.tally_item_name, s.qty_units, ga.godown_id, sa.sku_id
 FROM ((tally_stock_by_name s LEFT JOIN godown_aliases ga ON ((ga.alias_key = lower(btrim(s.godown_label))))) LEFT JOIN sku_aliases sa ON ((sa.alias_key = f_norm_key(s.tally_item_name))));
CREATE VIEW public.v_unmapped_stock_today AS
 WITH d AS (SELECT CASE WHEN (EXISTS ( SELECT 1 FROM tally_stock_by_name WHERE (tally_stock_by_name.as_of_date = CURRENT_DATE))) THEN CURRENT_DATE ELSE ( SELECT max(tally_stock_by_name.as_of_date) AS max FROM tally_stock_by_name) END AS as_of_date)
 SELECT s.as_of_date, s.godown_label, s.tally_item_name, sum(s.qty_units) AS qty_units, sum(s.stock_value) AS stock_value, (ga.godown_id IS NULL) AS missing_godown_map, (sa.sku_id IS NULL) AS missing_sku_map
 FROM (((tally_stock_by_name s JOIN d ON ((d.as_of_date = s.as_of_date))) LEFT JOIN godown_aliases ga ON ((ga.alias_key = lower(btrim(s.godown_label))))) LEFT JOIN sku_aliases sa ON ((sa.alias_key = f_norm_key(s.tally_item_name))))
 WHERE ((ga.godown_id IS NULL) OR (sa.sku_id IS NULL))
 GROUP BY s.as_of_date, s.godown_label, s.tally_item_name, ga.godown_id, sa.sku_id ORDER BY (sum(s.stock_value)) DESC NULLS LAST, (sum(s.qty_units)) DESC NULLS LAST;
CREATE FUNCTION public.upsert_godown_stock_snapshot(p_godown_code text, p_date date, p_rows jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
declare v_godown_id integer; v_inserted integer := 0;
begin
 select id into v_godown_id from public.godowns where code = p_godown_code limit 1;
 if v_godown_id is null then raise exception 'Godown with code % not found', p_godown_code; end if;
 delete from public.sku_stock_snapshot where godown_id = v_godown_id and as_of_date = p_date;
 if p_rows is null or jsonb_array_length(p_rows) = 0 then return 0; end if;
 insert into public.sku_stock_snapshot (sku_id, godown_id, qty_units, as_of_date, stock_value, stock_rate)
 select (rec->>'sku_id')::integer, v_godown_id, (rec->>'qty_units')::numeric, p_date,
  case when rec ? 'stock_value' then (rec->>'stock_value')::numeric else null end,
  case when rec ? 'stock_rate' then (rec->>'stock_rate')::numeric when rec ? 'stock_value' and nullif((rec->>'qty_units')::numeric, 0) is not null then (rec->>'stock_value')::numeric / nullif((rec->>'qty_units')::numeric, 0) else null end
 from jsonb_array_elements(p_rows) as rec where rec ? 'sku_id' and rec ? 'qty_units'
 on conflict (sku_id, godown_id, as_of_date) do update set qty_units = excluded.qty_units, stock_value = excluded.stock_value, stock_rate = excluded.stock_rate;
 get diagnostics v_inserted = row_count; return v_inserted; end $$;
CREATE FUNCTION public.push_stock_snapshot_from_aliases(p_date date) RETURNS integer LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$
declare rec record; v_count int := 0;
begin
 for rec in
  with mapped as (select s.as_of_date, s.qty_units, coalesce(s.stock_value, 0::numeric) as stock_value, v.godown_id, v.sku_id from public.tally_stock_by_name s
    join public.v_stock_to_ids v on v.as_of_date = s.as_of_date and v.godown_label = s.godown_label and v.tally_item_name = s.tally_item_name
    where s.as_of_date = p_date and v.godown_id is not null and v.sku_id is not null),
  roll as (select g.code as godown_code, m.sku_id, sum(m.qty_units)::numeric as qty_units, sum(m.stock_value)::numeric as stock_value from mapped m join public.godowns g on g.id = m.godown_id group by 1,2),
  payload as (select godown_code, jsonb_agg(jsonb_build_object('sku_id', sku_id,'qty_units', qty_units,'stock_value', stock_value) order by sku_id) as rows_json from roll group by godown_code)
  select godown_code, rows_json from payload
 loop perform public.upsert_godown_stock_snapshot(rec.godown_code, p_date, rec.rows_json); v_count := v_count + 1; end loop;
 return v_count; end $$;
-- reduced Stock Checker source with the production structure that matters: v_sku_stock_current (latest snapshot per sku/godown) and the
-- stock-checker branch `JOIN product_skus p ON (p.id = s.sku_id) AND p.is_active` (flag NOT present, exactly as live).
CREATE VIEW public.v_sku_stock_current AS
 WITH latest_date AS (SELECT max(sku_stock_snapshot.as_of_date) AS max_date FROM sku_stock_snapshot WHERE sku_stock_snapshot.as_of_date <= CURRENT_DATE)
 SELECT DISTINCT ON (s.sku_id, s.godown_id) s.sku_id, s.godown_id, s.qty_units, s.as_of_date, s.stock_value, s.stock_rate
 FROM (sku_stock_snapshot s JOIN latest_date ld ON ((s.as_of_date = ld.max_date))) ORDER BY s.sku_id, s.godown_id, s.as_of_date DESC;
CREATE VIEW public.v_stock_checker AS
 SELECT category_id, product_id, item, sku_id, pack_size, uom, stock_ik, stock_kkd, stock_ok, stock_value_ik, stock_value_kkd, stock_value_ok, stock_value_overall
 FROM ( WITH src AS (
    SELECT (p.product_id)::integer AS product_id, s.sku_id, g.code AS godown_code, sum(s.qty_units) AS stock_units, sum(COALESCE(s.stock_value, (0)::numeric)) AS stock_value
    FROM ((v_sku_stock_current s JOIN product_skus p ON (((p.id = s.sku_id) AND p.is_active))) JOIN godowns g ON ((g.id = s.godown_id)))
    GROUP BY p.product_id, s.sku_id, g.code
    HAVING ((sum(s.qty_units) <> (0)::numeric) OR (sum(COALESCE(s.stock_value, (0)::numeric)) <> (0)::numeric))
   ), agg AS (
    SELECT s.product_id, s.sku_id,
     sum(CASE WHEN upper(s.godown_code) = 'HO_IK' THEN s.stock_units ELSE 0::numeric END) AS stock_ik,
     sum(CASE WHEN upper(s.godown_code) = 'KKD' THEN s.stock_units ELSE 0::numeric END) AS stock_kkd,
     sum(CASE WHEN upper(s.godown_code) = 'HO_OK' THEN s.stock_units ELSE 0::numeric END) AS stock_ok,
     sum(CASE WHEN upper(s.godown_code) = 'HO_IK' THEN s.stock_value ELSE 0::numeric END) AS stock_value_ik,
     sum(CASE WHEN upper(s.godown_code) = 'KKD' THEN s.stock_value ELSE 0::numeric END) AS stock_value_kkd,
     sum(CASE WHEN upper(s.godown_code) = 'HO_OK' THEN s.stock_value ELSE 0::numeric END) AS stock_value_ok
    FROM src s GROUP BY s.product_id, s.sku_id)
   SELECT 1 AS category_id, pr.id AS product_id, pr.item, sku.id AS sku_id, sku.pack_size, sku.uom,
    COALESCE(a.stock_ik, 0::numeric) AS stock_ik, COALESCE(a.stock_kkd, 0::numeric) AS stock_kkd, COALESCE(a.stock_ok, 0::numeric) AS stock_ok,
    COALESCE(a.stock_value_ik, 0::numeric) AS stock_value_ik, COALESCE(a.stock_value_kkd, 0::numeric) AS stock_value_kkd, COALESCE(a.stock_value_ok, 0::numeric) AS stock_value_ok,
    (COALESCE(a.stock_value_ik, 0::numeric) + COALESCE(a.stock_value_kkd, 0::numeric) + COALESCE(a.stock_value_ok, 0::numeric)) AS stock_value_overall
   FROM ((agg a JOIN product_skus sku ON ((sku.id = a.sku_id))) JOIN products pr ON ((pr.id = a.product_id)))) source;
-- production sales alias consumers (verbatim definitions, unchanged by the candidate) and the production UNIQUE alias index
CREATE UNIQUE INDEX uq_sku_aliases_normalized_alias_text ON public.sku_aliases (normalize_key(alias_text));
CREATE TABLE public.tally_sales_vreg_snapshot(id bigserial PRIMARY KEY, voucher_date date, godown_label text, tally_item_name text, act_qty_value numeric, bill_qty_value numeric, billed_amount_value numeric, source_key text, inserted_at timestamptz DEFAULT now());
CREATE VIEW public.v_sales_daily_normalized AS
 SELECT s.voucher_date AS sales_date, sa.sku_id, ps.product_id, ga.godown_id, g.region_id, s.act_qty_value AS qty_units, s.bill_qty_value AS qty_billed, s.billed_amount_value AS billed_amount, s.source_key, s.inserted_at
 FROM ((((tally_sales_vreg_snapshot s JOIN sku_aliases sa ON ((normalize_key(sa.alias_text) = normalize_key(s.tally_item_name))))
   JOIN product_skus ps ON ((ps.id = sa.sku_id))) JOIN godown_aliases ga ON ((normalize_key(ga.alias_text) = normalize_key(s.godown_label)))) JOIN godowns g ON ((g.id = ga.godown_id)));
CREATE VIEW public.v_sales_unmapped_skus AS
 SELECT s.voucher_date AS sales_date, s.godown_label, s.tally_item_name, s.act_qty_value, s.bill_qty_value, s.source_key, s.inserted_at
 FROM (tally_sales_vreg_snapshot s LEFT JOIN sku_aliases sa ON ((normalize_key(sa.alias_text) = normalize_key(s.tally_item_name)))) WHERE (sa.sku_id IS NULL);
CREATE VIEW app_private.ei_sales_sku_keys AS
 SELECT normalize_key(a.alias_text) AS key, min(k.id) AS sku_id, min(k.product_id) AS product_id, bool_or(k.is_active) AS is_active, count(*) AS matches
 FROM (sku_aliases a JOIN product_skus k ON ((k.id = a.sku_id))) GROUP BY (normalize_key(a.alias_text));
CREATE TABLE public.sales_item_scope(id bigserial PRIMARY KEY, alias_text text, alias_key text, effective_from date, scope text);
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
CREATE TABLE public.fixture_marker(x int);
SELECT 'EI_FINAL_CLOSURE_FIXTURE_READY' AS notice;
-- governed alias writer (production semantics, verbatim logic) used by the seed test
CREATE FUNCTION public.upsert_sku_alias(p_alias text, p_sku_id integer, p_note text DEFAULT NULL::text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
declare v_alias_text text; v_normalized_key text; v_existing_alias_key text; v_existing_sku_id integer;
begin
 perform public.require_permission('module:tally-inv-mapping', true);
 if p_alias is null or btrim(p_alias) = '' then raise exception 'SKU alias must not be blank'; end if;
 if p_sku_id is null then raise exception 'SKU ID must not be null'; end if;
 if not exists (select 1 from public.product_skus ps where ps.id = p_sku_id) then raise exception 'SKU % does not exist', p_sku_id; end if;
 v_alias_text := regexp_replace(translate(btrim(p_alias),'–—−‐-‒﹘﹣⸺⸻','----------'),'\s+',' ','g');
 v_normalized_key := public.normalize_key(v_alias_text);
 if v_normalized_key is null or v_normalized_key = '' then raise exception 'SKU alias normalizes to an empty key'; end if;
 perform pg_advisory_xact_lock(hashtext('SKU_ALIAS:' || v_normalized_key));
 select sa.alias_key, sa.sku_id into v_existing_alias_key, v_existing_sku_id from public.sku_aliases sa where public.normalize_key(sa.alias_text) = v_normalized_key for update;
 if found then
  if v_existing_sku_id <> p_sku_id then raise exception 'SKU alias conflict: normalized alias "%" is already assigned to SKU %, requested SKU %', v_normalized_key, v_existing_sku_id, p_sku_id; end if;
  update public.sku_aliases set alias_text = v_alias_text, note = coalesce(p_note, note) where alias_key = v_existing_alias_key; return;
 end if;
 insert into public.sku_aliases (alias_text, sku_id, note) values (v_alias_text, p_sku_id, p_note);
end $$;
GRANT EXECUTE ON FUNCTION public.upsert_sku_alias(text,integer,text) TO authenticated, service_role;

-- sales month-state publication stubs: production structure/signatures of the statement-level refresh machinery (app_private.ei_sales_*),
-- with a call log so the harness can prove how many full refreshes a seed triggers.
CREATE TABLE app_private.ei_sales_month_state(singleton boolean PRIMARY KEY DEFAULT true, next_month date, ready boolean NOT NULL);
INSERT INTO app_private.ei_sales_month_state VALUES (true, '2027-01-01', true);
CREATE TABLE app_private.ei_sales_fact(voucher_date date);
INSERT INTO app_private.ei_sales_fact SELECT d::date FROM generate_series('2023-04-05'::date, '2026-12-21'::date, interval '1 month') d;
CREATE TABLE app_private.ei_sales_refresh_log(id bigserial PRIMARY KEY, months int);
CREATE FUNCTION app_private.ei_sales_refresh_months(p_months date[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $$
BEGIN INSERT INTO app_private.ei_sales_refresh_log(months) VALUES (coalesce(array_length(p_months,1),0)); END $$;
CREATE FUNCTION app_private.ei_sales_refresh_all_months() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp' AS $$
BEGIN
  IF (SELECT ready FROM app_private.ei_sales_month_state) THEN
    PERFORM app_private.ei_sales_refresh_months(ARRAY(SELECT DISTINCT date_trunc('month',voucher_date)::date FROM app_private.ei_sales_fact));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER ei_sales_state_sku_alias AFTER INSERT OR DELETE OR UPDATE ON public.sku_aliases FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_refresh_all_months();
CREATE TRIGGER ei_sales_state_sku_row AFTER INSERT OR DELETE ON public.product_skus FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_refresh_all_months();
