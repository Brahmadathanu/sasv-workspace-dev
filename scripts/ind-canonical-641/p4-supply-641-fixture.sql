-- P4 (#641) test fixture for a DISPOSABLE local database only.  Synthetic data.  The runner first loads the generation table, stock digest and set stamps
-- exactly as P5 creates them (extracted from the P5 migration), then this file.
CREATE ROLE authenticated NOLOGIN;
CREATE TABLE app_private.r3_rollback_defs(part int NOT NULL, signature text NOT NULL, definition text NOT NULL, def_md5 text NOT NULL,
  acl text, captured_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(part,signature));
CREATE TABLE public.tally_rm_stock_snapshot(id bigserial, as_of_date date, tally_item_name text, qty_value numeric, inserted_at timestamptz DEFAULT now(), source_key text);
CREATE TABLE public.tally_rm_rms_stock_snapshot(LIKE public.tally_rm_stock_snapshot INCLUDING ALL);
CREATE TABLE public.tally_plm_stock_snapshot(LIKE public.tally_rm_stock_snapshot INCLUDING ALL);
CREATE FUNCTION public.normalise_alias_key(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT lower(btrim(t)) $$;
CREATE FUNCTION public.app_has_permission(k text, a text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('fixture.procurement',true),''),'on')='on' $$;

CREATE TABLE public.inv_uom(id int PRIMARY KEY, code text);
INSERT INTO public.inv_uom VALUES(1,'Kg'),(2,'Nos'),(3,'L');
CREATE TABLE public.inv_stock_item(id bigint PRIMARY KEY, name text, default_uom_id int);
CREATE TABLE public.inv_stock_item_alias(id bigserial, inv_stock_item_id bigint, source_system text DEFAULT 'tally', source_kind text, status text DEFAULT 'mapped', alias_key text);

CREATE TABLE public.rm_reservation_snapshot_current_month(month_start date, product_id bigint, batch_number text, primary_state text, rm_stock_item_id bigint,
  rm_name text, rm_uom text, required_from_stock_qty numeric, stock_qty_current numeric, uncovered_qty numeric);
CREATE TABLE public.pm_reservation_snapshot_current_month(month_start date, product_id bigint, batch_number text, primary_state text, pm_stock_item_id bigint,
  pm_name text, pm_uom text, required_from_stock_qty numeric, stock_qty_current numeric, uncovered_qty numeric, is_optional_pm boolean DEFAULT false);
CREATE TABLE public.rm_status_snapshot_current_month(month_start date, product_id bigint, batch_number text, rm_stock_item_id bigint, stock_qty numeric, uncovered_qty numeric, shortage_after_receiving_qty numeric);
CREATE TABLE public.pm_status_snapshot_current_month(month_start date, product_id bigint, batch_number text, primary_state text, pm_stock_item_id bigint, stock_qty numeric, uncovered_qty numeric);
CREATE TABLE public.priority_queue_snapshot_current_month(month_start date, k text);
CREATE TABLE public.rm_blockers_snapshot_current_month(month_start date, rm_stock_item_id bigint);
CREATE TABLE public.pm_blockers_snapshot_current_month(month_start date, pm_stock_item_id bigint);

CREATE TABLE public.v_proc_indent_line_balance(stock_item_id bigint, uom_code text, remaining_qty numeric);
CREATE TABLE public.v_proc_indent_line_buylist_base(material_class_code text, approved_date date, qty_to_buy numeric, line_amount numeric);
CREATE TABLE public.proc_snapshot_refresh_control(refresh_name text, published_at timestamptz);
INSERT INTO public.proc_snapshot_refresh_control VALUES('procurement_execution_snapshots',now());
CREATE TABLE public.v_mrp_procurement_plan(month_start date, material_class_id int, stock_item_id bigint, gross_required_qty numeric);
CREATE TABLE public.fixture_plan(class int, x jsonb);
CREATE FUNCTION public.proc_pec_s5_unified_plan(a date,b date,class int,c text,d text,e boolean) RETURNS SETOF jsonb LANGUAGE sql STABLE AS $$ SELECT x FROM public.fixture_plan WHERE fixture_plan.class=$3 $$;
CREATE TABLE app_private.material_readiness_control(singleton boolean DEFAULT true, run_id bigint, calculated_at timestamptz, assessment_date date);
INSERT INTO app_private.material_readiness_control VALUES(true,1,now(),current_date);

-- stand-ins for the two replaced functions (the runner substitutes their md5s into the guard)
CREATE FUNCTION periodic_private.material_priority_v1(p_rows jsonb, p_rm jsonb, p_complete boolean) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $$ SELECT '{"contract":"OLD"}'::jsonb $$;
CREATE FUNCTION periodic_private.material_quantities_v1() RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $$ SELECT '{"contract":"OLD"}'::jsonb $$;
REVOKE ALL ON FUNCTION periodic_private.material_priority_v1(jsonb,jsonb,boolean), periodic_private.material_quantities_v1() FROM PUBLIC;
CREATE FUNCTION public.ei_periodic_report_document_v1(p_kind text, p_end date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog','pg_temp' SET statement_timeout TO '30s' SET TimeZone TO 'Asia/Kolkata' SET DateStyle TO 'ISO, YMD' AS $$ SELECT '{}'::jsonb $$;

-- ---- synthetic data ------------------------------------------------------------------------------------------------------------------------------------------
INSERT INTO public.inv_stock_item VALUES
 (1,'Full Cover Herb',1),(2,'Part Cover Cap',2),(3,'No Cover Bottle',2),(4,'Alpha Tie',1),(5,'Beta Tie',1),(6,'In Stock Herb',1),
 (7,'Unlinked Sudhi',1),(8,'Absent From Load',1),(9,'Negative Herb',1),(10,'Unit Herb',1),(11,'Disagree Herb',1),(12,'Optional Label',2);
INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,source_kind,alias_key)
 SELECT id, CASE WHEN id IN (2,3,12) THEN 'plm' ELSE 'rm' END, lower(name) FROM public.inv_stock_item WHERE id<>7;
INSERT INTO public.tally_rm_stock_snapshot(as_of_date,tally_item_name,qty_value)
 SELECT current_date,name,CASE id WHEN 9 THEN -0.48 ELSE 100 END FROM public.inv_stock_item WHERE id IN (1,4,5,6,9,10,11);
INSERT INTO public.tally_rm_rms_stock_snapshot(as_of_date,tally_item_name,qty_value) VALUES(current_date,'x',0);
INSERT INTO public.tally_plm_stock_snapshot(as_of_date,tally_item_name,qty_value) VALUES(current_date,'Part Cover Cap',10),(current_date,'No Cover Bottle',5),(current_date,'Optional Label',0);

CREATE FUNCTION public.fixture_line(p_kind text, p_item bigint, p_batch text, p_stage text, p_req numeric, p_stock numeric, p_unc numeric, p_opt boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date; n text; u text;
BEGIN
 SELECT s.name, x.code INTO n,u FROM public.inv_stock_item s JOIN public.inv_uom x ON x.id=s.default_uom_id WHERE s.id=p_item;
 IF p_kind='RM' THEN
  INSERT INTO public.rm_reservation_snapshot_current_month VALUES(m,1,p_batch,p_stage,p_item,n,CASE WHEN p_item=10 THEN 'L' ELSE u END,p_req,p_stock,p_unc);
  INSERT INTO public.rm_status_snapshot_current_month VALUES(m,1,p_batch,p_item,CASE WHEN p_stock>=0 THEN p_stock END,p_unc,p_unc);
 ELSE
  INSERT INTO public.pm_reservation_snapshot_current_month VALUES(m,1,p_batch,p_stage,p_item,n,u,p_req,p_stock,p_unc,p_opt);
  INSERT INTO public.pm_status_snapshot_current_month VALUES(m,1,p_batch,p_stage,p_item,p_stock,p_unc);
 END IF;
END $$;
-- 1 full cover: 3 batches short, 30 short, 50 indented
SELECT public.fixture_line('RM',1,b,'NOT_INITIATED',20,100,10) FROM unnest(ARRAY['F1','F2','F3']) b;
-- 2 part cover: 5 batches short (2 in process)
SELECT public.fixture_line('PM',2,b,CASE WHEN b IN ('P1','P2') THEN 'WIP' ELSE 'NOT_INITIATED' END,6,10,4) FROM unnest(ARRAY['P1','P2','P3','P4','P5']) b;
-- 3 no cover: 4 batches, own need exceeds stock in one
SELECT public.fixture_line('PM',3,b,'BOTTLED',CASE WHEN b='B1' THEN 9 ELSE 3 END,5,CASE WHEN b='B1' THEN 4 ELSE 3 END) FROM unnest(ARRAY['B1','B2','B3','B4']) b;
-- 4 and 5: equal batches; in-process count breaks the tie (Beta first), never quantity
SELECT public.fixture_line('RM',4,b,'NOT_INITIATED',500,100,400) FROM unnest(ARRAY['A1','A2']) b;
SELECT public.fixture_line('RM',5,b,CASE WHEN b='C1' THEN 'MIXED' ELSE 'NOT_INITIATED' END,101,100,1) FROM unnest(ARRAY['C1','C2']) b;
SELECT public.fixture_line('RM',6,'S1','NOT_INITIATED',10,100,0);
SELECT public.fixture_line('RM',7,'U1','NOT_INITIATED',10,NULL,NULL);
SELECT public.fixture_line('RM',8,'M1','NOT_INITIATED',10,NULL,NULL);
SELECT public.fixture_line('RM',9,'N1','NOT_INITIATED',10,-0.48,NULL);
SELECT public.fixture_line('RM',10,'U2','NOT_INITIATED',10,NULL,NULL);
SELECT public.fixture_line('RM',11,'D1','NOT_INITIATED',200,100,100);
UPDATE public.rm_status_snapshot_current_month SET stock_qty=90, uncovered_qty=110 WHERE rm_stock_item_id=11;
SELECT public.fixture_line('PM',12,'O1','NOT_INITIATED',10,0,10,true);

INSERT INTO public.v_proc_indent_line_balance VALUES(1,'Kg',50),(2,'Nos',7),(5,'Kg',1),(11,'Kg',500);
INSERT INTO public.v_proc_indent_line_buylist_base VALUES('RM',current_date-10,50,1000),('RM',current_date-200,1,500),('PM',current_date-5,7,NULL),('IND',current_date-1,1,20);
INSERT INTO public.fixture_plan VALUES
 (1,'{"stock_item_id":1,"uom_code":"Kg","gate":"AUTO_ELIGIBLE","net_after_indent":0,"mrp_net_qty":10,"stock_qty":100,"outstanding_indent_qty":50,"moq_qty":0,"stock_as_of":"2026-01-01"}'),
 (2,'{"stock_item_id":2,"uom_code":"Nos","gate":"MOQ_POLICY_REVIEW","net_after_indent":13,"mrp_net_qty":20,"stock_qty":10,"outstanding_indent_qty":7,"moq_qty":0,"stock_as_of":"2026-01-01"}'),
 (2,'{"stock_item_id":3,"uom_code":"Nos","gate":"STOCK_REVIEW","net_after_indent":8,"mrp_net_qty":8}');

CREATE FUNCTION public.fixture_publish() RETURNS void LANGUAGE plpgsql AS $$
DECLARE d record; m date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
 d:=app_private.material_stock_digest_v1();
 INSERT INTO app_private.material_refresh_generation(reason,queue_month,started_at,published_at,content_digest,rm_stock_as_of,rms_stock_as_of,pm_stock_as_of,set_stamps,step_ms)
 VALUES('FIXTURE',m,now(),now(),d.digest,d.rm_as_of,d.rms_as_of,d.pm_as_of,app_private.material_set_stamps_v1(m),'{}');
END $$;

-- indirect materials: two synthetic items from a stand-in requirement core
CREATE FUNCTION app_private.ind_requirement_core_v1(date,date,text,boolean) RETURNS SETOF jsonb LANGUAGE sql STABLE AS $$
 VALUES ('{"stock_item_id":101,"stock_item_name":"Synthetic strap","uom_code":"Nos","gate":"AUTO_ELIGIBLE","history_observed_months":12,"planned_gross_qty":10,"period_consumption":8,"stock_qty":2,"outstanding_indent_qty":3,"net_after_indent":5,"recommended_qty":6}'::jsonb),
        ('{"stock_item_id":102,"stock_item_name":"Synthetic soap","uom_code":"L","gate":"AUTO_ELIGIBLE","history_observed_months":12,"planned_gross_qty":4,"period_consumption":4,"stock_qty":0,"outstanding_indent_qty":1,"net_after_indent":3,"recommended_qty":3}'::jsonb) $$;
