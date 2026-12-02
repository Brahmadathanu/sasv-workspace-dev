CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE SCHEMA app_private;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text, name text);
INSERT INTO supabase_migrations.schema_migrations VALUES ('20261126102211','executive_intelligence_r3_r4_reporting_parity');

-- The surrounding production schema is represented at the columns used by the RPCs.
CREATE TABLE public.regions(id integer PRIMARY KEY, code text, name text);
CREATE TABLE public.godowns(id integer PRIMARY KEY, region_id integer, name text);
CREATE TABLE public.categories(id integer PRIMARY KEY, category_name text);
CREATE TABLE public.sub_categories(id integer PRIMARY KEY, category_id integer, subcategory_name text);
CREATE TABLE public.product_groups(id integer PRIMARY KEY, sub_category_id integer, group_name text);
CREATE TABLE public.sub_groups(id integer PRIMARY KEY, product_group_id integer, sub_group_name text);
CREATE TABLE public.products(id bigint PRIMARY KEY, item text, sub_group_id integer);
CREATE TABLE public.product_skus(id bigint PRIMARY KEY, product_id bigint, pack_size numeric, uom text,
 is_active boolean, price_list_ik boolean, price_list_ok boolean);
CREATE TABLE public.sku_aliases(alias_text text, sku_id bigint);
CREATE TABLE public.godown_aliases(alias_text text, godown_id integer);
CREATE TABLE public.sales_item_scope(id bigint GENERATED ALWAYS AS IDENTITY, alias_key text, effective_from date, scope text);
CREATE TABLE public.tally_sales_vreg_snapshot(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, voucher_date date,
 godown_label text,tally_item_name text,act_qty_value numeric,bill_qty_value numeric,canonical_qty_value numeric,
 billed_amount_value numeric,billed_amount_abs numeric,source_key text,source_desc text,parser_version text,parser_settings jsonb,
 inserted_at timestamptz DEFAULT now(), UNIQUE(voucher_date,godown_label,tally_item_name));
CREATE TABLE public.ei_debtor_alias(party_key text PRIMARY KEY, debtor_id bigint, is_active boolean);
CREATE TABLE public.ei_debtor_kyc(debtor_id bigint PRIMARY KEY, lifecycle_status text);
CREATE TABLE public.ei_debtor_state(id bigint PRIMARY KEY,region_id integer,is_active boolean,state_name text);
CREATE TABLE public.ei_debtor_district(id bigint PRIMARY KEY,state_id bigint,is_active boolean,district_name text);
CREATE TABLE public.ei_debtor_godown_district(godown_id integer,district_id bigint,is_active boolean,PRIMARY KEY(godown_id,district_id));
CREATE TABLE public.ei_debtor_area(id bigint PRIMARY KEY,district_id bigint,is_active boolean,area_name text);
CREATE TABLE public.ei_debtor_type(id bigint PRIMARY KEY,is_active boolean,name text);
CREATE TABLE app_private.ei_debtor_classification_effective(debtor_id bigint PRIMARY KEY,region_id integer,
 godown_id integer,state_id bigint,district_id bigint,area_id bigint,type_id bigint,is_valid boolean);
CREATE FUNCTION public.normalize_key(t text) RETURNS text LANGUAGE sql IMMUTABLE
SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT lower(regexp_replace(translate(btrim(t),'–—−‐-‒﹘﹣⸺⸻','----------'),'\s+',' ','g'))
$$;
CREATE INDEX idx_vreg_item ON public.tally_sales_vreg_snapshot(tally_item_name);
CREATE INDEX idx_vreg_voucher_godown ON public.tally_sales_vreg_snapshot(voucher_date,godown_label);
CREATE INDEX idx_tally_sales_vreg_snapshot_voucher_date ON public.tally_sales_vreg_snapshot(voucher_date);
CREATE INDEX fixture_sku_key ON public.sku_aliases(public.normalize_key(alias_text));
CREATE INDEX fixture_godown_key ON public.godown_aliases(public.normalize_key(alias_text));
CREATE VIEW public.v_sales_daily_normalized WITH (security_invoker=true) AS
 SELECT s.voucher_date AS sales_date FROM public.tally_sales_vreg_snapshot s
 JOIN public.sku_aliases a ON public.normalize_key(a.alias_text)=public.normalize_key(s.tally_item_name)
 JOIN public.product_skus k ON k.id=a.sku_id
 JOIN public.godown_aliases ga ON public.normalize_key(ga.alias_text)=public.normalize_key(s.godown_label)
 JOIN public.godowns g ON g.id=ga.godown_id;
CREATE FUNCTION app_private.ei_read_lens(text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT current_setting('role')='none' OR (current_setting('role')='authenticated' AND coalesce(current_setting('fixture.sales',true)='yes',false))
$$;
CREATE FUNCTION app_private.ei_has_capability(text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT app_private.ei_read_lens('sales') $$;
CREATE FUNCTION public.ei_can_read_sales() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(app_private.ei_read_lens('sales'),false) $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN current_setting('role')='authenticated' THEN '00000000-0000-0000-0000-000000000001'::uuid END
$$;
CREATE TABLE app_private.fixture_etl_admins(user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_etl_admin(p_user uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS (SELECT FROM app_private.fixture_etl_admins a WHERE a.user_id=p_user)
$$;
ALTER TABLE public.tally_sales_vreg_snapshot ENABLE ROW LEVEL SECURITY;
CREATE POLICY tally_sales_vreg_snapshot_authenticated_read ON public.tally_sales_vreg_snapshot
 FOR SELECT TO authenticated USING ((SELECT app_private.ei_read_lens('sales')
  OR coalesce(current_setting('fixture.origin_sales',true)='yes',false)));
CREATE POLICY tally_sales_vreg_snapshot_etl_admin_write ON public.tally_sales_vreg_snapshot
 FOR ALL TO authenticated USING (public.is_etl_admin((SELECT auth.uid())))
 WITH CHECK (public.is_etl_admin((SELECT auth.uid())));
CREATE VIEW public.v_ei_sales_product_hierarchy AS
 SELECT p.id AS product_id,c.id AS category_id,sc.id AS subcategory_id,pg.id AS group_id,sg.id AS subgroup_id
 FROM public.products p LEFT JOIN public.sub_groups sg ON sg.id=p.sub_group_id
 LEFT JOIN public.product_groups pg ON pg.id=sg.product_group_id LEFT JOIN public.sub_categories sc ON sc.id=pg.sub_category_id
 LEFT JOIN public.categories c ON c.id=sc.category_id;
CREATE FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer)
 RETURNS TABLE(month_start date,sku_id integer,product_id bigint,region_id integer,godown_id integer,
 qty_units numeric,qty_billed numeric,billed_amount numeric,source_max_inserted_at timestamptz,amount_ambiguous boolean)
 LANGUAGE sql AS $$ SELECT NULL::date,NULL::integer,NULL::bigint,NULL::integer,NULL::integer,
 NULL::numeric,NULL::numeric,NULL::numeric,NULL::timestamptz,NULL::boolean WHERE false $$;
GRANT USAGE ON SCHEMA app_private TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE ALL ON public.ei_debtor_alias,public.ei_debtor_kyc FROM authenticated;
GRANT ALL ON public.tally_sales_vreg_snapshot TO service_role;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role;

INSERT INTO public.regions VALUES (1,'IK','Inside'),(2,'OK','Outside');
INSERT INTO public.godowns VALUES (11,1,'Assigned'),(22,2,'Selling'),(33,2,'Other assigned');
INSERT INTO public.categories VALUES (1,'Category');
INSERT INTO public.sub_categories VALUES (1,1,'Subcategory');
INSERT INTO public.product_groups VALUES (1,1,'Group');
INSERT INTO public.sub_groups VALUES (1,1,'Subgroup');
INSERT INTO public.products VALUES (1,'Product A',1),(2,'Product B',1);
INSERT INTO public.product_skus VALUES (1,1,1,'g',true,true,false),(2,2,2,'g',false,false,false);
INSERT INTO public.sku_aliases VALUES ('item',1),('old item',1),('excluded',2),('sale b',2),('leap item',1);
INSERT INTO public.godown_aliases VALUES ('selling',22);
INSERT INTO public.sales_item_scope(alias_key,effective_from,scope) VALUES ('excluded','2024-01-01','RAW_MATERIAL');
INSERT INTO public.ei_debtor_alias VALUES ('one',1,true),('second alias',1,true),('inactive',2,false),
 ('draft',3,true),('invalid',4,true),('no class',5,true),('other',6,true);
INSERT INTO public.ei_debtor_kyc VALUES (1,'ACTIVE'),(2,'ACTIVE'),(3,'DRAFT'),(4,'ACTIVE'),(5,'DRAFT'),(6,'ACTIVE');
INSERT INTO public.ei_debtor_state VALUES (1,1,true,'State A'),(2,2,true,'State B');
INSERT INTO public.ei_debtor_district VALUES (1,1,true,'District A'),(2,2,true,'District B');
INSERT INTO public.ei_debtor_area VALUES (1,1,true,'Area A'),(2,2,true,'Area B');
INSERT INTO public.ei_debtor_godown_district VALUES (11,1,true),(33,2,true);
INSERT INTO public.ei_debtor_type VALUES (1,true,'Retail');
INSERT INTO app_private.ei_debtor_classification_effective VALUES
 (1,1,11,1,1,1,1,true),(3,1,11,1,1,1,1,true),(4,1,11,1,1,1,1,false),(6,2,33,2,2,2,1,true);
