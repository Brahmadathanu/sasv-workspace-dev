-- Stage the month-aligned reusable Sales state derived from the analytical fact.
-- Cells are keyed by month and hold additive measures plus a day bitmask, so any period
-- that is a run of whole months is answered from a few thousand rows; only the partial
-- month edges of a period are read from the fact. Scope eligibility (and, for the party
-- state, alias eligibility) is baked in and refreshed by the maintenance triggers below.
-- Nothing reads this state until 02_activate.sql dispatches to it.
BEGIN;
SET LOCAL lock_timeout = '2s';

-- Shared invoker mappings (also used by the fast reader).
CREATE OR REPLACE VIEW app_private.ei_sales_sku_keys WITH (security_invoker=true) AS
  SELECT public.normalize_key(a.alias_text) AS key,min(k.id) AS sku_id,min(k.product_id)::bigint AS product_id,bool_or(k.is_active) AS is_active,count(*) AS matches
  FROM public.sku_aliases a JOIN public.product_skus k ON k.id=a.sku_id GROUP BY 1;
CREATE OR REPLACE VIEW app_private.ei_sales_godown_keys WITH (security_invoker=true) AS
  SELECT public.normalize_key(a.alias_text) AS key,min(g.id) AS godown_id,min(g.region_id) AS region_id,count(*) AS matches
  FROM public.godown_aliases a JOIN public.godowns g ON g.id=a.godown_id GROUP BY 1;
CREATE OR REPLACE VIEW app_private.ei_sales_scope_periods WITH (security_invoker=true) AS
 WITH scope_events AS (
  SELECT DISTINCT ON(c.alias_key,c.effective_from) c.alias_key,c.effective_from,c.scope
  FROM public.sales_item_scope c ORDER BY c.alias_key,c.effective_from,c.id DESC
 )
  SELECT e.alias_key,e.effective_from,lead(e.effective_from) OVER(PARTITION BY e.alias_key ORDER BY e.effective_from) AS next_effective_from,e.scope
  FROM scope_events e;
REVOKE ALL ON app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods
  FROM PUBLIC,anon,authenticated;
GRANT SELECT ON app_private.ei_sales_sku_keys, app_private.ei_sales_godown_keys, app_private.ei_sales_scope_periods
  TO service_role;

CREATE TABLE app_private.ei_sales_month_cell (
  month date NOT NULL,item_id integer NOT NULL,depot_id integer NOT NULL,
  n_rows integer NOT NULL,n_entries integer NOT NULL,day_mask integer NOT NULL,
  cs integer,ss numeric,ca integer,sa numeric,cac integer,sac numeric,cb integer,sb numeric,
  p_rows integer,p_attr integer,p_ins timestamptz,
  p_cs integer,p_ss numeric,p_ca integer,p_sa numeric,p_cac integer,p_sac numeric,p_cb integer,p_sb numeric,
  PRIMARY KEY (month,item_id,depot_id)
);
-- party_id: >0 ledger label, 0 entry without ledger, -1 voucher without decodable entries.
CREATE TABLE app_private.ei_sales_month_party (
  month date NOT NULL,party_id integer NOT NULL,
  n_rows integer NOT NULL,n_entries integer NOT NULL,n_purch integer NOT NULL,
  cs integer,ss numeric,ca integer,sa numeric,cac integer,sac numeric,cb integer,sb numeric,ae_sa numeric,
  PRIMARY KEY (month,party_id)
);
CREATE TABLE app_private.ei_sales_month_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  next_month date,ready boolean NOT NULL DEFAULT false
);
INSERT INTO app_private.ei_sales_month_state DEFAULT VALUES;
REVOKE ALL ON app_private.ei_sales_month_cell,app_private.ei_sales_month_party,app_private.ei_sales_month_state
  FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE app_private.ei_sales_month_cell ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.ei_sales_month_party ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.ei_sales_month_state ENABLE ROW LEVEL SECURITY;

-- Cells of an arbitrary date range of the fact (used for refresh and for partial-month edges).
CREATE FUNCTION app_private.ei_sales_cells(p_from date,p_to date)
RETURNS TABLE(month date,item_id integer,depot_id integer,n_rows integer,n_entries integer,day_mask integer,
  cs integer,ss numeric,ca integer,sa numeric,cac integer,sac numeric,cb integer,sb numeric,
  p_rows integer,p_attr integer,p_ins timestamptz,
  p_cs integer,p_ss numeric,p_ca integer,p_sa numeric,p_cac integer,p_sac numeric,p_cb integer,p_sb numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  WITH ex AS MATERIALIZED (
    SELECT l.id AS item_id,c.effective_from,c.next_effective_from
    FROM app_private.ei_sales_scope_periods c JOIN app_private.ei_sales_label l ON l.kind='I' AND l.key=c.alias_key
    WHERE c.scope IS NOT NULL AND c.scope NOT IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')
  )
  SELECT date_trunc('month',f.voucher_date)::date,f.item_id,f.depot_id,
    count(*)::integer,(count(*) FILTER(WHERE f.ordinality>0))::integer,
    bit_or(1<<(extract(day FROM f.voucher_date)::integer-1)),
    count(f.billed_amount)::integer,sum(f.billed_amount),count(f.billed_amount_abs)::integer,sum(f.billed_amount_abs),
    count(f.actual_qty)::integer,sum(f.actual_qty),count(f.billed_qty)::integer,sum(f.billed_qty),
    (count(*) FILTER(WHERE f.ordinality<=1))::integer,(count(*) FILTER(WHERE f.ordinality=1))::integer,max(f.parent_inserted_at),
    count(f.parent_billed_amount)::integer,sum(f.parent_billed_amount),count(f.parent_billed_amount_abs)::integer,sum(f.parent_billed_amount_abs),
    count(f.parent_actual_qty)::integer,sum(f.parent_actual_qty),count(f.parent_billed_qty)::integer,sum(f.parent_billed_qty)
  FROM app_private.ei_sales_fact f
  WHERE f.voucher_date BETWEEN p_from AND p_to
    AND NOT EXISTS (SELECT 1 FROM ex e WHERE e.item_id=f.item_id AND e.effective_from<=f.voucher_date
      AND (e.next_effective_from IS NULL OR f.voucher_date<e.next_effective_from))
  GROUP BY 1,2,3
$$;

-- Party cells of the alias-eligible, scope-eligible rows of a date range.
CREATE FUNCTION app_private.ei_sales_party_cells(p_from date,p_to date)
RETURNS TABLE(month date,party_id integer,n_rows integer,n_entries integer,n_purch integer,
  cs integer,ss numeric,ca integer,sa numeric,cac integer,sac numeric,cb integer,sb numeric,ae_sa numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  WITH ex AS MATERIALIZED (
    SELECT l.id AS item_id,c.effective_from,c.next_effective_from
    FROM app_private.ei_sales_scope_periods c JOIN app_private.ei_sales_label l ON l.kind='I' AND l.key=c.alias_key
    WHERE c.scope IS NOT NULL AND c.scope NOT IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')
  ), oki AS MATERIALIZED (
    SELECT l.id FROM app_private.ei_sales_label l JOIN app_private.ei_sales_sku_keys sk ON sk.key=l.key AND sk.matches=1 WHERE l.kind='I'
  ), okd AS MATERIALIZED (
    SELECT l.id FROM app_private.ei_sales_label l JOIN app_private.ei_sales_godown_keys g ON g.key=l.key AND g.matches=1 WHERE l.kind='D'
  )
  SELECT date_trunc('month',f.voucher_date)::date,
    CASE WHEN f.ordinality=0 THEN -1 WHEN f.party_id IS NULL THEN 0 ELSE f.party_id END,
    count(*)::integer,(count(*) FILTER(WHERE f.ordinality>0))::integer,
    (count(*) FILTER(WHERE f.actual_qty>0 OR f.billed_qty>0 OR f.billed_amount>0))::integer,
    count(f.billed_amount)::integer,sum(f.billed_amount),count(f.billed_amount_abs)::integer,sum(f.billed_amount_abs),
    count(f.actual_qty)::integer,sum(f.actual_qty),count(f.billed_qty)::integer,sum(f.billed_qty),
    sum(f.billed_amount_abs) FILTER(WHERE f.ordinality>0)
  FROM app_private.ei_sales_fact f JOIN oki ON oki.id=f.item_id JOIN okd ON okd.id=f.depot_id
  WHERE f.voucher_date BETWEEN p_from AND p_to
    AND NOT EXISTS (SELECT 1 FROM ex e WHERE e.item_id=f.item_id AND e.effective_from<=f.voucher_date
      AND (e.next_effective_from IS NULL OR f.voucher_date<e.next_effective_from))
  GROUP BY 1,2
$$;

-- Rebuild the state of whole months from the fact. Idempotent; serialized per month.
CREATE FUNCTION app_private.ei_sales_refresh_months(p_months date[])
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE m date;
BEGIN
  IF p_months IS NULL THEN RETURN; END IF;
  FOR m IN SELECT DISTINCT date_trunc('month',x)::date FROM unnest(p_months) x WHERE x IS NOT NULL ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(hashtext('ei_sales_month_state'),m-date '2000-01-01');
    DELETE FROM app_private.ei_sales_month_cell WHERE month=m;
    INSERT INTO app_private.ei_sales_month_cell SELECT * FROM app_private.ei_sales_cells(m,(m+interval '1 month - 1 day')::date);
    DELETE FROM app_private.ei_sales_month_party WHERE month=m;
    INSERT INTO app_private.ei_sales_month_party SELECT * FROM app_private.ei_sales_party_cells(m,(m+interval '1 month - 1 day')::date);
  END LOOP;
END $$;

-- Owner-run, resumable build of every month present in the fact (p_months months per call).
CREATE FUNCTION app_private.ei_sales_month_backfill(p_months integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE st app_private.ei_sales_month_state%ROWTYPE; first_m date; last_m date; batch_last date;
BEGIN
  IF p_months IS NULL OR p_months NOT BETWEEN 1 AND 24 THEN
    RAISE EXCEPTION 'Invalid Sales month batch size' USING ERRCODE='22023';
  END IF;
  SELECT * INTO STRICT st FROM app_private.ei_sales_month_state FOR UPDATE;
  IF st.ready THEN RETURN true; END IF;
  SELECT coalesce(st.next_month,date_trunc('month',min(voucher_date))::date),date_trunc('month',max(voucher_date))::date
    INTO first_m,last_m FROM app_private.ei_sales_fact;
  IF first_m IS NULL OR first_m>last_m THEN
    UPDATE app_private.ei_sales_month_state SET ready=true; RETURN true;
  END IF;
  batch_last := least(last_m,(first_m+(p_months-1)*interval '1 month')::date);
  PERFORM app_private.ei_sales_refresh_months(ARRAY(SELECT generate_series(first_m::timestamp,batch_last::timestamp,interval '1 month')::date));
  UPDATE app_private.ei_sales_month_state SET next_month=(batch_last+interval '1 month')::date,ready=batch_last>=last_m
    RETURNING ready INTO st.ready;
  RETURN st.ready;
END $$;

CREATE FUNCTION app_private.ei_sales_refresh_all_months()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF (SELECT ready FROM app_private.ei_sales_month_state) THEN
    PERFORM app_private.ei_sales_refresh_months(ARRAY(SELECT DISTINCT date_trunc('month',voucher_date)::date FROM app_private.ei_sales_fact));
  END IF;
  RETURN NULL;
END $$;

-- Fast Territory reader for unfiltered, non-export requests of parent-level groups. Whole months come from
-- app_private.ei_sales_month_cell / ei_sales_month_party; only partial-month edges are read from the fact.
-- Exact: analytical/entry/parent rows, observed days, every sum, status split, audit, residuals and the
-- period-level customer counts. Row- and status-level distinct measures that need entry grain are omitted (NULL).
CREATE TYPE app_private.ei_sales_measure AS (
  analytical_rows bigint,customer_entries bigint,parent_rows bigint,observed_days bigint,source_ledgers bigint,
  mapped_customers bigint,purchasing_customers bigint,sales_value numeric,absolute_sales_value numeric,
  actual_packages numeric,billed_packages numeric
);

CREATE FUNCTION app_private.ei_sales_territory_fast(
 p_from date, p_to date, p_group text, p_period text, p_filters jsonb,
 p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET jit=off SET plan_cache_mode=force_custom_plan AS $$
DECLARE
 a date; start_date date; preceding_start date; preceding_end date; year_start date; year_end date; latest date;
 result jsonb;
 status_labels constant text[] := ARRAY['CLASSIFIED','KYC_INCOMPLETE','CLASSIFICATION_INVALID',
   'CLASSIFICATION_MISSING','ALIAS_INACTIVE','IDENTITY_UNMAPPED','IDENTITY_MISSING','ATTRIBUTION_UNAVAILABLE'];
 territory_filter constant boolean := false;
BEGIN
 PERFORM public.ei_sales_access();
 SELECT n.sales_date INTO latest FROM public.v_sales_daily_normalized n
 WHERE n.sales_date IS NOT NULL ORDER BY n.sales_date DESC LIMIT 1;
 a := coalesce(p_to,latest);
 IF a IS NULL THEN RETURN jsonb_build_object('rows','[]'::jsonb,'total',0,'coverage','NO_MAPPED_DATA'); END IF;
 IF NOT isfinite(a) OR a<date '1902-01-01' OR latest IS NULL OR a>latest
    OR (p_period='custom' AND (p_from IS NULL OR p_to IS NULL))
    OR (p_period<>'custom' AND p_from IS NOT NULL)
 THEN RAISE EXCEPTION 'Invalid Territory anchor' USING ERRCODE='22023'; END IF;
 start_date := CASE p_period WHEN 'custom' THEN p_from WHEN 'mtd' THEN date_trunc('month',a)::date
    WHEN 'ytd' THEN make_date(extract(year FROM a)::integer-(extract(month FROM a)<4)::integer,4,1)
    ELSE (date_trunc('month',a)-interval '11 months')::date END;
 IF NOT isfinite(start_date) OR start_date<date '1902-01-01' OR a<start_date OR a-start_date>365
 THEN RAISE EXCEPTION 'Invalid bounded Territory period' USING ERRCODE='22023'; END IF;
 preceding_start := CASE WHEN p_period='mtd' THEN (start_date-interval '1 month')::date
                         ELSE start_date-(a-start_date+1) END;
 preceding_end := CASE WHEN p_period='mtd' THEN least(preceding_start+(a-start_date),start_date-1)
                       ELSE start_date-1 END;
 year_start := (start_date-interval '1 year')::date;
 year_end := (a-interval '1 year')::date;

 WITH requested_periods AS MATERIALIZED (
   SELECT 'CURRENT' AS period,start_date AS starts,a AS ends
   UNION ALL SELECT 'PRECEDING',preceding_start,preceding_end
   UNION ALL SELECT 'YEAR_AGO',year_start,year_end
 ), period_map AS MATERIALIZED (
   SELECT period,starts,ends,first_value(period) OVER (
     PARTITION BY starts,ends ORDER BY CASE period WHEN 'CURRENT' THEN 1 WHEN 'PRECEDING' THEN 2 ELSE 3 END
   ) AS work_period
   FROM requested_periods
 ), periods AS MATERIALIZED (
   SELECT period,starts,ends,
     CASE period WHEN 'CURRENT' THEN 1 WHEN 'PRECEDING' THEN 2 ELSE 4 END AS period_bit
   FROM period_map WHERE period=work_period
 ), segs AS MATERIALIZED (
   -- ff..fl is the run of whole months; everything outside it is read from the fact.
   SELECT period,period_bit,starts,ends,
     CASE WHEN starts=date_trunc('month',starts)::date THEN starts ELSE (date_trunc('month',starts)+interval '1 month')::date END AS ff,
     CASE WHEN ends=(date_trunc('month',ends)+interval '1 month - 1 day')::date THEN ends ELSE (date_trunc('month',ends)-interval '1 day')::date END AS fl
   FROM periods
 ), ranges AS MATERIALIZED (
   SELECT period_bit,starts AS r_from,ends AS r_to FROM segs WHERE ff>fl
   UNION ALL SELECT period_bit,starts,ff-1 FROM segs WHERE ff<=fl AND starts<ff
   UNION ALL SELECT period_bit,fl+1,ends FROM segs WHERE ff<=fl AND ends>fl
 ), item_cells AS MATERIALIZED (
   SELECT s.period_bit,c.month,c.item_id,c.depot_id,c.n_rows,c.n_entries,c.day_mask,c.cs,c.ss,c.ca,c.sa,c.cac,c.sac,c.cb,c.sb,
     c.p_rows,c.p_attr,c.p_ins,c.p_cs,c.p_ss,c.p_ca,c.p_sa,c.p_cac,c.p_sac,c.p_cb,c.p_sb
   FROM segs s JOIN app_private.ei_sales_month_cell c ON s.ff<=s.fl AND c.month BETWEEN s.ff AND s.fl
   UNION ALL
   SELECT r.period_bit,c.* FROM ranges r CROSS JOIN LATERAL app_private.ei_sales_cells(r.r_from,r.r_to) c
 ), items AS MATERIALIZED (
   SELECT l.id AS item_id,sk.sku_id,sk.product_id,h.category_id,h.subcategory_id,h.group_id,h.subgroup_id
   FROM app_private.ei_sales_label l
   JOIN app_private.ei_sales_sku_keys sk ON sk.key=l.key AND sk.matches=1
   LEFT JOIN public.v_ei_sales_product_hierarchy h ON h.product_id=sk.product_id
   WHERE l.kind='I'
 ), depots AS MATERIALIZED (
   SELECT l.id AS depot_id,g.godown_id,g.region_id
   FROM app_private.ei_sales_label l JOIN app_private.ei_sales_godown_keys g ON g.key=l.key AND g.matches=1
   WHERE l.kind='D'
 ), mapped AS MATERIALIZED (
   SELECT c.period_bit,c.month,
     (CASE p_group
       WHEN 'selling_region' THEN d.region_id WHEN 'selling_godown' THEN d.godown_id
       WHEN 'category' THEN i.category_id WHEN 'subcategory' THEN i.subcategory_id
       WHEN 'group' THEN i.group_id WHEN 'subgroup' THEN i.subgroup_id
       WHEN 'product' THEN i.product_id WHEN 'sku' THEN i.sku_id
       WHEN 'month' THEN (c.month-date '2000-01-01')
     END)::bigint AS dk,
     c.n_rows,c.n_entries,c.day_mask,c.cs,c.ss,c.ca,c.sa,c.cac,c.sac,c.cb,c.sb,
     c.p_rows,c.p_attr,c.p_ins,c.p_cs,c.p_ss,c.p_ca,c.p_sa,c.p_cac,c.p_sac,c.p_cb,c.p_sb
   FROM item_cells c JOIN items i ON i.item_id=c.item_id JOIN depots d ON d.depot_id=c.depot_id
 ), dk_month AS (
   SELECT period_bit,dk,month,sum(n_rows) AS n_rows,sum(n_entries) AS n_entries,bit_or(day_mask) AS mask,
     sum(cs) AS cs,sum(ss) AS ss,sum(ca) AS ca,sum(sa) AS sa,sum(cac) AS cac,sum(sac) AS sac,sum(cb) AS cb,sum(sb) AS sb,
     sum(p_rows) AS p_rows
   FROM mapped GROUP BY period_bit,dk,month
 ), dk_level AS (
   SELECT period_bit,dk,sum(n_rows) AS analytical_rows,sum(n_entries) AS customer_entries,sum(p_rows) AS parent_rows,
     sum(bit_count(mask::bit(32))) AS observed_days,
     CASE WHEN sum(cs)=sum(n_rows) THEN sum(ss) END AS sales_value,
     CASE WHEN sum(ca)=sum(n_rows) THEN sum(sa) END AS absolute_sales_value,
     CASE WHEN sum(cac)=sum(n_rows) THEN sum(sac) END AS actual_packages,
     CASE WHEN sum(cb)=sum(n_rows) THEN sum(sb) END AS billed_packages
   FROM dk_month GROUP BY period_bit,dk
 ), all_month AS (
   SELECT period_bit,month,bit_or(day_mask) AS mask FROM mapped GROUP BY period_bit,month
 ), all_days AS (
   SELECT period_bit,sum(bit_count(mask::bit(32))) AS observed_days FROM all_month GROUP BY period_bit
 ), all_level AS (
   SELECT m.period_bit,sum(m.n_rows) AS analytical_rows,sum(m.n_entries) AS customer_entries,sum(m.p_rows) AS parent_rows,
     CASE WHEN sum(m.cs)=sum(m.n_rows) THEN sum(m.ss) END AS sales_value,
     CASE WHEN sum(m.ca)=sum(m.n_rows) THEN sum(m.sa) END AS absolute_sales_value,
     CASE WHEN sum(m.cac)=sum(m.n_rows) THEN sum(m.sac) END AS actual_packages,
     CASE WHEN sum(m.cb)=sum(m.n_rows) THEN sum(m.sb) END AS billed_packages,
     max(m.p_ins) AS p_ins,sum(m.p_attr) AS p_attr,
     CASE WHEN sum(m.p_cs)=sum(m.p_rows) THEN sum(m.p_ss) END AS p_sales,
     CASE WHEN sum(m.p_ca)=sum(m.p_rows) THEN sum(m.p_sa) END AS p_abs,
     CASE WHEN sum(m.p_cac)=sum(m.p_rows) THEN sum(m.p_sac) END AS p_act,
     CASE WHEN sum(m.p_cb)=sum(m.p_rows) THEN sum(m.p_sb) END AS p_bil
   FROM mapped m GROUP BY m.period_bit
 ), party_cells AS MATERIALIZED (
   SELECT s.period_bit,c.party_id,c.n_rows,c.n_entries,c.n_purch,c.cs,c.ss,c.ca,c.sa,c.cac,c.sac,c.cb,c.sb,c.ae_sa
   FROM segs s JOIN app_private.ei_sales_month_party c ON s.ff<=s.fl AND c.month BETWEEN s.ff AND s.fl
   UNION ALL
   SELECT r.period_bit,c.party_id,c.n_rows,c.n_entries,c.n_purch,c.cs,c.ss,c.ca,c.sa,c.cac,c.sac,c.cb,c.sb,c.ae_sa
   FROM ranges r CROSS JOIN LATERAL app_private.ei_sales_party_cells(r.r_from,r.r_to) c
 ), identities AS MATERIALIZED (
   SELECT l.id AS party_id,CASE WHEN al.is_active THEN al.debtor_id END AS debtor_id,
     c.region_id AS assigned_region,c.godown_id AS assigned_godown,c.state_id,c.district_id,c.area_id,c.type_id,
     CASE
       WHEN al.is_active IS NOT TRUE THEN 5
       WHEN c.debtor_id IS NULL THEN 4
       WHEN app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid)='INVALID' THEN 3
       WHEN app_private.ei_debtor_effective_status(k.lifecycle_status,c.is_valid)='ACTIVE' THEN 1
       ELSE 2
     END::smallint AS status
   FROM app_private.ei_sales_label l
   JOIN public.ei_debtor_alias al ON al.party_key=l.key
   LEFT JOIN public.ei_debtor_kyc k ON k.debtor_id=al.debtor_id AND al.is_active
   LEFT JOIN app_private.ei_debtor_classification_effective c ON c.debtor_id=al.debtor_id AND al.is_active
   WHERE l.kind='P'
 ), pp AS MATERIALIZED (
   SELECT p.period_bit,p.party_id,sum(p.n_rows) AS n_rows,sum(p.n_entries) AS n_entries,sum(p.n_purch) AS n_purch,
     sum(p.cs) AS cs,sum(p.ss) AS ss,sum(p.ca) AS ca,sum(p.sa) AS sa,sum(p.cac) AS cac,sum(p.sac) AS sac,
     sum(p.cb) AS cb,sum(p.sb) AS sb,sum(p.ae_sa) AS ae_sa
   FROM party_cells p GROUP BY p.period_bit,p.party_id
 ), pstat AS MATERIALIZED (
   SELECT pp.*,CASE WHEN pp.party_id=-1 THEN 8 WHEN pp.party_id=0 THEN 7 ELSE coalesce(i.status,6) END::smallint AS status,i.debtor_id,
     i.assigned_region,i.assigned_godown,i.state_id,i.district_id,i.area_id,i.type_id
   FROM pp LEFT JOIN identities i ON i.party_id=pp.party_id AND pp.party_id>0
 ), excl AS MATERIALIZED (
   SELECT l.id AS item_id,c.effective_from,c.next_effective_from
   FROM app_private.ei_sales_scope_periods c JOIN app_private.ei_sales_label l ON l.kind='I' AND l.key=c.alias_key
   WHERE c.scope IS NOT NULL AND c.scope NOT IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')
 ), st_cnt AS (
   -- Attribution-status partition only: exact distinct parents and days per status, read from the fact
   -- (a distinct count cannot be composed from month cells). Empty and skipped for every other group.
   SELECT s.period_bit,s.status,count(DISTINCT s.parent_id) AS parent_rows,count(DISTINCT s.voucher_date) AS observed_days
   FROM (SELECT p.period_bit,f.parent_id,f.voucher_date,
           CASE WHEN f.ordinality=0 THEN 8 WHEN f.party_id IS NULL THEN 7 ELSE coalesce(i.status,6) END::smallint AS status
         FROM periods p JOIN app_private.ei_sales_fact f ON f.voucher_date BETWEEN p.starts AND p.ends
         JOIN items it ON it.item_id=f.item_id JOIN depots dp ON dp.depot_id=f.depot_id
         LEFT JOIN identities i ON i.party_id=f.party_id
         WHERE p_group='status' AND NOT EXISTS (SELECT 1 FROM excl e WHERE e.item_id=f.item_id AND e.effective_from<=f.voucher_date
           AND (e.next_effective_from IS NULL OR f.voucher_date<e.next_effective_from))) s
   GROUP BY 1,2
 ), l2 AS (
   SELECT period_bit,status,sum(n_rows) AS analytical_rows,sum(n_entries) AS customer_entries,
     count(*) FILTER(WHERE party_id>0) AS source_ledgers,count(DISTINCT debtor_id) AS mapped_customers,
     count(DISTINCT debtor_id) FILTER(WHERE n_purch>0) AS purchasing_customers,
     CASE WHEN sum(cs)=sum(n_rows) THEN sum(ss) END AS sales_value,
     CASE WHEN sum(ca)=sum(n_rows) THEN sum(sa) END AS absolute_sales_value,
     CASE WHEN sum(cac)=sum(n_rows) THEN sum(sac) END AS actual_packages,
     CASE WHEN sum(cb)=sum(n_rows) THEN sum(sb) END AS billed_packages
   FROM pstat GROUP BY period_bit,status
 ), terr_dk AS (
   -- Territory dimensions come from the party state: exact sums and exact per-row customer counts.
   SELECT period_bit,
     (CASE p_group
       WHEN 'region' THEN CASE WHEN status=1 THEN assigned_region END
       WHEN 'assigned_godown' THEN CASE WHEN status=1 THEN assigned_godown END
       WHEN 'state' THEN CASE WHEN status=1 THEN state_id END
       WHEN 'district' THEN CASE WHEN status=1 THEN district_id END
       WHEN 'area' THEN CASE WHEN status=1 THEN area_id END
       WHEN 'debtor_type' THEN CASE WHEN status=1 THEN type_id END
     END)::bigint AS dk,
     sum(n_rows) AS analytical_rows,sum(n_entries) AS customer_entries,
     count(*) FILTER(WHERE party_id>0) AS source_ledgers,count(DISTINCT debtor_id) AS mapped_customers,
     count(DISTINCT debtor_id) FILTER(WHERE n_purch>0) AS purchasing_customers,
     CASE WHEN sum(cs)=sum(n_rows) THEN sum(ss) END AS sales_value,
     CASE WHEN sum(ca)=sum(n_rows) THEN sum(sa) END AS absolute_sales_value,
     CASE WHEN sum(cac)=sum(n_rows) THEN sum(sac) END AS actual_packages,
     CASE WHEN sum(cb)=sum(n_rows) THEN sum(sb) END AS billed_packages
   FROM pstat WHERE p_group IN ('region','assigned_godown','state','district','area','debtor_type') GROUP BY 1,2
 ), l3c AS (
   SELECT period_bit,count(*) FILTER(WHERE party_id>0) AS source_ledgers,count(DISTINCT debtor_id) AS mapped_customers,
     count(DISTINCT debtor_id) FILTER(WHERE n_purch>0) AS purchasing_customers
   FROM pstat GROUP BY period_bit
 ), pnames AS MATERIALIZED (
   SELECT period_bit::smallint AS period_bit,period COLLATE "C" AS period FROM periods
 ), work_measures AS MATERIALIZED (
   SELECT pn.period,d.dk AS dimension_key,NULL::smallint AS status,1 AS grouping_level,
     d.analytical_rows,d.customer_entries,d.parent_rows,d.observed_days,
     NULL::bigint AS source_ledgers,NULL::bigint AS mapped_customers,NULL::bigint AS purchasing_customers,
     d.sales_value,d.absolute_sales_value,d.actual_packages,d.billed_packages
   FROM dk_level d JOIN pnames pn ON pn.period_bit=d.period_bit
   WHERE p_group NOT IN ('all','status','region','assigned_godown','state','district','area','debtor_type')
   UNION ALL
   SELECT pn.period,d.dk,NULL::smallint,1,d.analytical_rows,d.customer_entries,NULL::bigint,NULL::bigint,
     d.source_ledgers,d.mapped_customers,d.purchasing_customers,
     d.sales_value,d.absolute_sales_value,d.actual_packages,d.billed_packages
   FROM terr_dk d JOIN pnames pn ON pn.period_bit=d.period_bit
   UNION ALL
   SELECT pn.period,NULL,x.status,2,x.analytical_rows,x.customer_entries,sc.parent_rows,sc.observed_days,x.source_ledgers,x.mapped_customers,x.purchasing_customers,
     x.sales_value,x.absolute_sales_value,x.actual_packages,x.billed_packages
   FROM l2 x LEFT JOIN st_cnt sc ON sc.period_bit=x.period_bit AND sc.status=x.status JOIN pnames pn ON pn.period_bit=x.period_bit
   UNION ALL
   SELECT pn.period,NULL,NULL,3,t.analytical_rows,t.customer_entries,t.parent_rows,ad.observed_days,
     c.source_ledgers,c.mapped_customers,c.purchasing_customers,
     t.sales_value,t.absolute_sales_value,t.actual_packages,t.billed_packages
   FROM all_level t JOIN pnames pn ON pn.period_bit=t.period_bit JOIN all_days ad ON ad.period_bit=t.period_bit
   JOIN l3c c ON c.period_bit=t.period_bit
 ), measures AS (
   SELECT p.period,CASE WHEN p_group='month' THEN (date '2000-01-01'+m.dimension_key::integer)::text ELSE m.dimension_key::text END AS dimension_key,
     status_labels[m.status] AS status,m.grouping_level,m.analytical_rows,m.customer_entries,
     m.parent_rows,m.observed_days,m.source_ledgers,m.mapped_customers,m.purchasing_customers,
     m.sales_value,m.absolute_sales_value,m.actual_packages,m.billed_packages
   FROM work_measures m JOIN pnames pn ON pn.period=m.period JOIN period_map p ON p.work_period=pn.period
   WHERE m.grouping_level IN (1,2,3) AND (m.grouping_level<>1 OR p_group NOT IN ('all','status'))
   UNION ALL
   SELECT p.period,CASE WHEN p_group='all' THEN 'ALL' ELSE status_labels[m.status] END,NULL,1,m.analytical_rows,m.customer_entries,m.parent_rows,m.observed_days,m.source_ledgers,
     m.mapped_customers,m.purchasing_customers,m.sales_value,m.absolute_sales_value,m.actual_packages,m.billed_packages
   FROM work_measures m JOIN pnames pn ON pn.period=m.period JOIN period_map p ON p.work_period=pn.period
   WHERE (p_group='all' AND m.grouping_level=3) OR (p_group='status' AND m.grouping_level=2)
 ), scope AS (
   SELECT pn.period,t.parent_rows,t.p_attr::bigint AS attributed_parent_rows,ad.observed_days,t.p_ins AS source_max_inserted_at,
     t.p_sales AS sales_value,t.p_abs AS absolute_sales_value,t.p_act AS actual_packages,t.p_bil AS billed_packages
   FROM all_level t JOIN pnames pn ON pn.period_bit=t.period_bit JOIN all_days ad ON ad.period_bit=t.period_bit
 ), scope_status AS (
   SELECT NULL::text AS period,NULL::text AS status WHERE false
 ), audit AS (
   SELECT pn.period,count(*) FILTER(WHERE s.party_id>0) AS source_ledgers,
     count(*) FILTER(WHERE s.party_id>0 AND s.debtor_id IS NOT NULL) AS mapped_ledgers,
     coalesce(sum(s.n_rows) FILTER(WHERE s.debtor_id IS NOT NULL),0)::bigint AS mapped_entries,
     coalesce(sum(s.n_rows) FILTER(WHERE s.status=1),0)::bigint AS classified_entries,
     coalesce(sum(s.n_entries),0)::bigint AS customer_entries,
     sum(s.ae_sa) AS attributed_absolute,sum(s.sa) FILTER(WHERE s.status=1) AS classified_absolute,
     sum(s.sa) FILTER(WHERE s.debtor_id IS NOT NULL) AS mapped_absolute,
     CASE WHEN sum(s.cs)=sum(s.n_rows) THEN sum(s.ss) END AS signed_total,
     CASE WHEN sum(s.ca)=sum(s.n_rows) THEN sum(s.sa) END AS absolute_total,
     CASE WHEN sum(s.cac)=sum(s.n_rows) THEN sum(s.sac) END AS actual_total,
     CASE WHEN sum(s.cb)=sum(s.n_rows) THEN sum(s.sb) END AS billed_total
   FROM pstat s JOIN pnames pn ON pn.period_bit=s.period_bit GROUP BY pn.period
 ), pivot AS MATERIALIZED (
   SELECT dimension_key,
     (array_agg(ROW(analytical_rows,customer_entries,parent_rows,observed_days,source_ledgers,mapped_customers,
        purchasing_customers,sales_value,absolute_sales_value,actual_packages,billed_packages)::app_private.ei_sales_measure)
        FILTER(WHERE period='CURRENT'))[1] AS cur,
     (array_agg(ROW(analytical_rows,customer_entries,parent_rows,observed_days,source_ledgers,mapped_customers,
        purchasing_customers,sales_value,absolute_sales_value,actual_packages,billed_packages)::app_private.ei_sales_measure)
        FILTER(WHERE period='PRECEDING'))[1] AS prec,
     (array_agg(ROW(analytical_rows,customer_entries,parent_rows,observed_days,source_ledgers,mapped_customers,
        purchasing_customers,sales_value,absolute_sales_value,actual_packages,billed_packages)::app_private.ei_sales_measure)
        FILTER(WHERE period='YEAR_AGO'))[1] AS yr
   FROM measures WHERE grouping_level=1 AND (p_group<>'month' OR period='CURRENT')
   GROUP BY dimension_key
 ), grouped AS (
   SELECT k.dimension_key,(k.cur).sales_value AS sales_value,
     CASE WHEN k.dimension_key IS NOT NULL THEN
       CASE p_group
         WHEN 'region' THEN (SELECT name FROM public.regions WHERE id=k.dimension_key::bigint)
         WHEN 'selling_region' THEN (SELECT name FROM public.regions WHERE id=k.dimension_key::bigint)
         WHEN 'assigned_godown' THEN (SELECT name FROM public.godowns WHERE id=k.dimension_key::bigint)
         WHEN 'selling_godown' THEN (SELECT name FROM public.godowns WHERE id=k.dimension_key::bigint)
         WHEN 'state' THEN (SELECT state_name FROM public.ei_debtor_state WHERE id=k.dimension_key::bigint)
         WHEN 'district' THEN (SELECT district_name FROM public.ei_debtor_district WHERE id=k.dimension_key::bigint)
         WHEN 'area' THEN (SELECT area_name FROM public.ei_debtor_area WHERE id=k.dimension_key::bigint)
         WHEN 'debtor_type' THEN (SELECT name FROM public.ei_debtor_type WHERE id=k.dimension_key::bigint)
         WHEN 'category' THEN (SELECT category_name FROM public.categories WHERE id=k.dimension_key::bigint)
         WHEN 'subcategory' THEN (SELECT subcategory_name FROM public.sub_categories WHERE id=k.dimension_key::bigint)
         WHEN 'group' THEN (SELECT group_name FROM public.product_groups WHERE id=k.dimension_key::bigint)
         WHEN 'subgroup' THEN (SELECT sub_group_name FROM public.sub_groups WHERE id=k.dimension_key::bigint)
         WHEN 'product' THEN (SELECT item FROM public.products WHERE id=k.dimension_key::bigint)
         WHEN 'sku' THEN (SELECT concat(pr.item,' · ',sk.pack_size,' ',sk.uom) FROM public.product_skus sk
                           JOIN public.products pr ON pr.id=sk.product_id WHERE sk.id=k.dimension_key::bigint)
         ELSE k.dimension_key END ELSE 'Unresolved or missing' END AS label,
     k.cur AS current_measures,k.prec AS preceding_measures,k.yr AS year_measures,
     (SELECT sc.sales_value FROM scope sc WHERE sc.period='CURRENT') AS scope_sales
   FROM pivot k
 ), ranked AS (
   SELECT grouped.*,row_number() OVER(ORDER BY
     CASE WHEN p_sort='value_desc' THEN sales_value END DESC NULLS LAST,
     CASE WHEN p_sort='value_asc' THEN sales_value END ASC NULLS LAST,
     dimension_key COLLATE "C" NULLS LAST) AS ordinal
   FROM grouped
   WHERE nullif(btrim(p_search),'') IS NULL
     OR strpos(lower(coalesce(label,'')),lower(btrim(p_search)))>0
     OR strpos(lower(coalesce(dimension_key,'')),lower(btrim(p_search)))>0
 ), totals AS (SELECT count(*) AS n FROM ranked)
 SELECT jsonb_build_object('anchor',a,'group',p_group,'period',p_period,'filters',p_filters,'search',p_search,
   'classification_basis','CURRENT_VALID_ACTIVE_KYC','import_completeness','NOT_CERTIFIED',
   'comparison_basis',CASE WHEN p_period='mtd' THEN 'MATCHED_CALENDAR_DAY_CAPPED_AT_MONTH_END' ELSE 'ADJACENT_EQUAL_DAYS_AND_CALENDAR_YEAR_SHIFT' END,
   'contribution_basis','ELIGIBLE_SCOPE_BEFORE_ASSIGNED_TERRITORY_FILTERS',
   'dimensions',CASE WHEN p_include_dimensions THEN jsonb_build_object(
     'regions',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]') FROM public.regions),
     'godowns',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'region_id',region_id) ORDER BY name,id),'[]') FROM public.godowns),
     'states',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',state_name,'region_id',region_id) ORDER BY state_name,id),'[]')
        FROM public.ei_debtor_state WHERE is_active),
     'districts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.district_name,'state_id',d.state_id) ORDER BY d.district_name,d.id),'[]')
        FROM public.ei_debtor_district d JOIN public.ei_debtor_state st ON st.id=d.state_id WHERE d.is_active AND st.is_active),
     'godown_districts',(SELECT coalesce(jsonb_agg(jsonb_build_object('godown_id',g.godown_id,'district_id',g.district_id) ORDER BY g.godown_id,g.district_id),'[]')
        FROM public.ei_debtor_godown_district g JOIN public.ei_debtor_district d ON d.id=g.district_id
        JOIN public.ei_debtor_state st ON st.id=d.state_id WHERE g.is_active AND d.is_active AND st.is_active),
     'areas',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.area_name,'district_id',a.district_id) ORDER BY a.area_name,a.id),'[]')
        FROM public.ei_debtor_area a JOIN public.ei_debtor_district d ON d.id=a.district_id
        JOIN public.ei_debtor_state st ON st.id=d.state_id WHERE a.is_active AND d.is_active AND st.is_active),
     'debtor_types',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]')
        FROM public.ei_debtor_type WHERE is_active)) END,
   'total',totals.n,'has_more',NOT p_export AND totals.n>p_offset+p_limit,
   'export_scope',CASE WHEN NOT p_export THEN 'CURRENT_PAGE' WHEN totals.n<=20000 THEN 'ALL_FILTERED' ELSE 'LIMIT_EXCEEDED' END,
   -- Build comparison JSON only for the requested page (or a full export).
   'rows',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'key',dimension_key,'label',label,
      'current',to_jsonb(current_measures)-ARRAY['period','grouping_level','dimension_key','status'],
      'preceding',to_jsonb(preceding_measures)-ARRAY['period','grouping_level','dimension_key','status'],
      'year_ago',to_jsonb(year_measures)-ARRAY['period','grouping_level','dimension_key','status'],
      'asp_actual_package',CASE WHEN (current_measures).actual_packages>0 THEN
        sales_value/(current_measures).actual_packages END,
      'asp_billed_package',CASE WHEN (current_measures).billed_packages>0 THEN
        sales_value/(current_measures).billed_packages END,
      'contribution_pct',CASE WHEN scope_sales>0 THEN 100*sales_value/scope_sales END,
      'preceding_delta',sales_value-(preceding_measures).sales_value,
      'year_ago_delta',sales_value-(year_measures).sales_value,
      'preceding_growth_pct',CASE WHEN (preceding_measures).sales_value>0 THEN
        100*(sales_value-(preceding_measures).sales_value)/(preceding_measures).sales_value END,
      'year_ago_growth_pct',CASE WHEN (year_measures).sales_value>0 THEN
        100*(sales_value-(year_measures).sales_value)/(year_measures).sales_value END
      ) ORDER BY ordinal) FROM ranked
      WHERE (p_export AND totals.n<=20000) OR (NOT p_export AND ordinal>p_offset AND ordinal<=p_offset+p_limit)),'[]'),
   'periods',(SELECT jsonb_agg(jsonb_build_object('key',w.period,'from',w.starts,'to',w.ends,
     'scope',to_jsonb(s)-'period','selection',to_jsonb(m)-ARRAY['period','grouping_level','dimension_key','status'],
     'attribution',to_jsonb(u)-ARRAY['period','signed_total','absolute_total','actual_total','billed_total'],
     'coverage_pct',jsonb_build_object(
       'parents_attributed',100.0*s.attributed_parent_rows/nullif(s.parent_rows,0),
       'source_ledgers_mapped',100.0*u.mapped_ledgers/nullif(u.source_ledgers,0),
       'absolute_sales_attributed',CASE WHEN s.absolute_sales_value>0 THEN 100*coalesce(u.attributed_absolute,0)/s.absolute_sales_value END,
       'absolute_sales_mapped',CASE WHEN s.absolute_sales_value>0 THEN 100*coalesce(u.mapped_absolute,0)/s.absolute_sales_value END,
       'absolute_sales_classified',CASE WHEN s.absolute_sales_value>0 THEN 100*coalesce(u.classified_absolute,0)/s.absolute_sales_value END),
     'scope_statuses',coalesce(CASE WHEN territory_filter THEN (SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','status'])
         FROM scope_status z WHERE z.period=w.work_period) ELSE
       (SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','grouping_level','dimension_key','status'])
         FROM measures z WHERE z.period=w.period AND z.grouping_level=2) END,'{}'),
     'statuses',coalesce((SELECT jsonb_object_agg(z.status,to_jsonb(z)-ARRAY['period','grouping_level','dimension_key','status'])
         FROM measures z WHERE z.period=w.period AND z.grouping_level=2),'{}'),
     'residual',jsonb_build_object('sales_value',s.sales_value-u.signed_total,'absolute_sales_value',s.absolute_sales_value-u.absolute_total,
       'actual_packages',s.actual_packages-u.actual_total,'billed_packages',s.billed_packages-u.billed_total))
     ORDER BY CASE w.period WHEN 'CURRENT' THEN 1 WHEN 'PRECEDING' THEN 2 ELSE 3 END)
     FROM period_map w LEFT JOIN scope s ON s.period=w.work_period LEFT JOIN audit u ON u.period=w.work_period
     LEFT JOIN measures m ON m.period=w.period AND m.grouping_level=3))
 INTO result FROM totals;
 RETURN result;
END $$;

-- Capture: the fact trigger now also refreshes the months it touched, and deletes do too.
CREATE OR REPLACE FUNCTION app_private.ei_sales_sync_fact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE changed public.tally_sales_vreg_snapshot[];
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM app_private.ei_sales_write_fact((SELECT array_agg(ROW(n.*)::public.tally_sales_vreg_snapshot) FROM new_rows n),false);
    PERFORM app_private.ei_sales_refresh_months(ARRAY(SELECT DISTINCT n.voucher_date FROM new_rows n WHERE n.voucher_date IS NOT NULL));
  ELSE
    SELECT array_agg(ROW(n.*)::public.tally_sales_vreg_snapshot) INTO changed FROM new_rows n LEFT JOIN old_rows o ON o.id=n.id
    WHERE o.id IS NULL OR
      (n.voucher_date,n.tally_item_name,n.godown_label,n.customer_breakdown,n.act_qty_value,n.bill_qty_value,
       n.billed_amount_value,n.billed_amount_abs,n.inserted_at) IS DISTINCT FROM
      (o.voucher_date,o.tally_item_name,o.godown_label,o.customer_breakdown,o.act_qty_value,o.bill_qty_value,
       o.billed_amount_value,o.billed_amount_abs,o.inserted_at);
    IF changed IS NOT NULL THEN
      DELETE FROM app_private.ei_sales_fact f USING unnest(changed) AS c WHERE f.parent_id=c.id;
      PERFORM app_private.ei_sales_write_fact(changed,false);
      PERFORM app_private.ei_sales_refresh_months(
        ARRAY(SELECT c.voucher_date FROM unnest(changed) AS c WHERE c.voucher_date IS NOT NULL)
        || ARRAY(SELECT o.voucher_date FROM old_rows o WHERE o.voucher_date IS NOT NULL AND o.id IN (SELECT c.id FROM unnest(changed) AS c)));
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION app_private.ei_sales_sync_fact_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM app_private.ei_sales_refresh_months(ARRAY(SELECT DISTINCT o.voucher_date FROM old_rows o WHERE o.voucher_date IS NOT NULL));
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION app_private.ei_sales_cells(date,date),app_private.ei_sales_party_cells(date,date),
  app_private.ei_sales_refresh_months(date[]),app_private.ei_sales_month_backfill(integer),
  app_private.ei_sales_refresh_all_months(),app_private.ei_sales_sync_fact_delete()
  FROM PUBLIC,anon,authenticated,service_role;

REVOKE ALL ON FUNCTION app_private.ei_sales_territory_fast(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) FROM PUBLIC,anon,authenticated,service_role;

LOCK TABLE public.tally_sales_vreg_snapshot IN SHARE ROW EXCLUSIVE MODE;
CREATE TRIGGER ei_sales_fact_delete AFTER DELETE ON public.tally_sales_vreg_snapshot
REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_sync_fact_delete();
-- Eligibility inputs: any change rebuilds every month (rare administrative edits).
CREATE TRIGGER ei_sales_state_scope AFTER INSERT OR UPDATE OR DELETE ON public.sales_item_scope
FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_refresh_all_months();
CREATE TRIGGER ei_sales_state_sku_alias AFTER INSERT OR UPDATE OR DELETE ON public.sku_aliases
FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_refresh_all_months();
CREATE TRIGGER ei_sales_state_godown_alias AFTER INSERT OR UPDATE OR DELETE ON public.godown_aliases
FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_refresh_all_months();
CREATE TRIGGER ei_sales_state_sku_row AFTER INSERT OR DELETE ON public.product_skus
FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_refresh_all_months();
CREATE TRIGGER ei_sales_state_godown_row AFTER INSERT OR DELETE ON public.godowns
FOR EACH STATEMENT EXECUTE FUNCTION app_private.ei_sales_refresh_all_months();
COMMIT;
