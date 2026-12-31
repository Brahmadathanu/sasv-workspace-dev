-- Periodic Reporting: two additive management indicators (read-only function bodies).  PROPOSED, NOT APPLIED: development and testing only until separately approved.
--
-- 1. public.get_mis_finished_goods_scope_analytics gains one key, by_godown (FG_BY_GODOWN_V1): for each finished-goods godown its name, its stock value and the number of
--    SKUs that are out of stock or low there.  Counted from the rows the function already reads (s); no table is read again.  Rules:
--      applicable  : the SKU has a forecast above zero at THAT godown.  No forecast demand there means the SKU is never out of stock or low there;
--      out_of_stock: applicable and recorded stock is zero;
--      low         : applicable, recorded stock is above zero and the canonical cover at that godown (mos_*) is under 1 month.  Never overlaps out_of_stock;
--      negative    : applicable and recorded stock is below zero, counted apart; not_assessed: stock or forecast evidence is missing (traded stock carries no forecast).
--    The stock evidence, until now evaluated three times per call, is read once and reused for the two reported copies.  Every existing key keeps its value.
-- 2. periodic_private.section_v1, section sales_territory of the full report only, gains one key, districts (SALES_DISTRICTS_V1): sales by the customer's district from the
--    existing Sales reader public.ei_sales_territory (group 'district', page form, so the month-state reader serves it).  Same period, same access check, same attribution.
--
-- Unchanged: every existing key and value, grants, owners, volatility, timeouts, admission lock, tables, indexes and jobs.  A client that does not know the keys ignores them; the new
-- client works without them (it shows the region and the stock value by godown without the counts).
-- Rollback: scripts/periodic-reporting/management-indicators-rollback.sql.  Acceptance: scripts/periodic-reporting/management-indicators-run.sh
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE FUNCTION periodic_private.sales_districts_v1(a date, b date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $f$
 SELECT jsonb_build_object('contract','SALES_DISTRICTS_V1','from',a,'to',b,'complete',r.whole,
  'scope_value',(SELECT p#>'{scope,sales_value}' FROM jsonb_array_elements(r.j->'periods') p WHERE p->>'key'='CURRENT'),
  -- sales that carry no district; NULL when it cannot be stated because more districts have sales than one page holds
  'without_district_value',CASE WHEN r.whole THEN (SELECT coalesce(sum((x#>>'{current,sales_value}')::numeric),0)
    FROM jsonb_array_elements(r.j->'rows') x WHERE x->>'key' IS NULL) END,
  'districts',(SELECT count(*) FROM jsonb_array_elements(r.j->'rows') x WHERE x->>'key' IS NOT NULL AND x#>>'{current,sales_value}' IS NOT NULL),
  'rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('key',t.x->'key','label',t.x->'label','sales_value',t.x#>'{current,sales_value}',
     'contribution_pct',t.x->'contribution_pct') ORDER BY t.i),'[]'::jsonb)
    FROM (SELECT x,i FROM jsonb_array_elements(r.j->'rows') WITH ORDINALITY z(x,i) WHERE x->>'key' IS NOT NULL AND x#>>'{current,sales_value}' IS NOT NULL ORDER BY i LIMIT 10) t))
 -- the reader sorts by value with districts that sold nothing in this period last, so one of those on the page means every district that sold is on it
 FROM (SELECT q.j,NOT coalesce((q.j->>'has_more')::boolean,true) OR EXISTS(SELECT 1 FROM jsonb_array_elements(q.j->'rows') x WHERE x#>>'{current,sales_value}' IS NULL) whole
  FROM (SELECT public.ei_sales_territory(p_from=>a,p_to=>b,p_group=>'district',p_period=>'custom',p_limit=>200,p_offset=>0,p_export=>false) j OFFSET 0) q OFFSET 0) r
$f$;
REVOKE ALL ON FUNCTION periodic_private.sales_districts_v1(date,date) FROM PUBLIC;

DO $patch$
DECLARE r record; e jsonb; d text; n int; acl text; own oid;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.get_mis_finished_goods_scope_analytics(text,text,text)','9e36767b7136a430d6aba9fe84694493',jsonb_build_array(
    jsonb_build_array($a$  WITH s AS MATERIALIZED ($a$, $b$  WITH ev AS MATERIALIZED (SELECT app_private.ei_fg_stock_evidence() j), s AS MATERIALIZED ($b$),
    jsonb_build_array($a$'as_of', (app_private.ei_fg_stock_evidence()->>'as_of')$a$, $b$'as_of', ((SELECT j FROM ev)->>'as_of')$b$),
    jsonb_build_array($a$'whole_business_stock_evidence',app_private.ei_fg_stock_evidence(),$a$, $b$'whole_business_stock_evidence',(SELECT j FROM ev),$b$),
    jsonb_build_array($a$FROM s GROUP BY cover_status) g ON g.cover_status = k.key)
  ) INTO r;$a$, $b$FROM s GROUP BY cover_status) g ON g.cover_status = k.key),
    'by_godown', jsonb_build_object('contract','FG_BY_GODOWN_V1','low_cover_months',1,'low_excludes_out_of_stock',true,'demand_basis','SKU_GODOWN_FORECAST','rows',
      (SELECT jsonb_agg(jsonb_build_object('code',x.code,'name',x.name,'stock_value',x.val,'applicable_skus',x.applicable,'out_of_stock_skus',x.zero,'low_skus',x.low,'negative_skus',x.neg,'not_assessed_skus',x.missing) ORDER BY x.ord)
       FROM (SELECT q.ord,q.code,q.name,CASE WHEN count(c.val)=count(c.sku_id) THEN sum(c.val) END val,count(*) FILTER (WHERE c.fc>0) applicable,
               count(*) FILTER (WHERE c.fc>0 AND c.st=0) zero,count(*) FILTER (WHERE c.fc>0 AND c.st>0 AND c.mos<1) low,count(*) FILTER (WHERE c.fc>0 AND c.st<0) neg,
               count(*) FILTER (WHERE (c.st IS NULL AND (c.fc IS NULL OR c.fc>0)) OR (c.fc IS NULL AND NOT c.is_traded)) missing
             FROM (SELECT v.ord,g.code,g.name FROM public.godowns g JOIN (VALUES ('HO_IK',1),('HO_OK',2),('KKD',3)) v(code,ord) ON v.code=g.code) q
             JOIN (SELECT s.sku_id,s.is_traded,l.* FROM s CROSS JOIN LATERAL (VALUES ('HO_IK',s.stock_ik,s.forecast_ik,s.mos_ik,s.stock_value_ik),
               ('HO_OK',s.stock_ok,s.forecast_ok,s.mos_ok,s.stock_value_ok),('KKD',s.stock_kkd,s.forecast_kkd,s.mos_kkd,s.stock_value_kkd)) l(code,st,fc,mos,val)) c ON c.code=q.code
             GROUP BY q.ord,q.code,q.name) x))
  ) INTO r;$b$))),
  ('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)','4830e686700e9f1a6766746861c3243e',jsonb_build_array(
    jsonb_build_array($a$     v:=v||jsonb_build_object('source_availability',av,'unassigned_reasons',terr_reasons);
$a$, $b$     v:=v||jsonb_build_object('source_availability',av,'unassigned_reasons',terr_reasons);
     IF complete AND k='sales_territory' THEN v:=v||jsonb_build_object('districts',periodic_private.sales_districts_v1(f,least(d,lat))); END IF;
$b$)))
 ) t(sig,pin,edits) LOOP
  d:=pg_get_functiondef(r.sig::regprocedure); SELECT proacl::text,proowner INTO acl,own FROM pg_proc WHERE oid=r.sig::regprocedure;
  IF md5(d)<>r.pin THEN RAISE EXCEPTION '% is not the reviewed preimage (found %)',r.sig,md5(d); END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(r.edits) LOOP
   n:=(length(d)-length(replace(d,e->>0,'')))/length(e->>0);
   IF n<>1 THEN RAISE EXCEPTION '%: anchor found % times, expected once: %',r.sig,n,left(e->>0,60); END IF;
   d:=replace(d,e->>0,e->>1);
  END LOOP;
  EXECUTE d;
  IF pg_get_functiondef(r.sig::regprocedure) IS DISTINCT FROM d OR (SELECT (proacl::text,proowner) IS DISTINCT FROM (acl,own) FROM pg_proc WHERE oid=r.sig::regprocedure)
  THEN RAISE EXCEPTION '% was not replaced as reviewed',r.sig; END IF;
 END LOOP;
END $patch$;
COMMIT;
