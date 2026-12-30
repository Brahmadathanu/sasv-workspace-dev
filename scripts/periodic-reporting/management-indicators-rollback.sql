-- Rollback of 20261231090000_periodic_management_indicators: restores both functions to their exact preimages (md5 checked before and after) and drops the district helper.
-- Refuses when the change is not installed or when a function has been changed since.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $patch$
DECLARE r record; e jsonb; d text; n int; acl text; own oid;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.get_mis_finished_goods_scope_analytics(text,text,text)','9e36767b7136a430d6aba9fe84694493','FG_BY_GODOWN_V1',jsonb_build_array(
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
  ('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)','4830e686700e9f1a6766746861c3243e','sales_districts_v1',jsonb_build_array(
    jsonb_build_array($a$     v:=v||jsonb_build_object('source_availability',av,'unassigned_reasons',terr_reasons);
$a$, $b$     v:=v||jsonb_build_object('source_availability',av,'unassigned_reasons',terr_reasons);
     IF complete AND k='sales_territory' THEN v:=v||jsonb_build_object('districts',periodic_private.sales_districts_v1(f,least(d,lat))); END IF;
$b$)))
 ) t(sig,pin,mark,edits) LOOP
  d:=pg_get_functiondef(r.sig::regprocedure); SELECT proacl::text,proowner INTO acl,own FROM pg_proc WHERE oid=r.sig::regprocedure;
  IF position(r.mark in d)=0 THEN RAISE EXCEPTION '% does not hold the change',r.sig; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(r.edits) LOOP
   n:=(length(d)-length(replace(d,e->>1,'')))/length(e->>1);
   IF n<>1 THEN RAISE EXCEPTION '%: anchor found % times, expected once: %',r.sig,n,left(e->>1,60); END IF;
   d:=replace(d,e->>1,e->>0);
  END LOOP;
  IF md5(d)<>r.pin THEN RAISE EXCEPTION '% would not return to the reviewed preimage (found %)',r.sig,md5(d); END IF;
  EXECUTE d;
  IF pg_get_functiondef(r.sig::regprocedure) IS DISTINCT FROM d OR (SELECT (proacl::text,proowner) IS DISTINCT FROM (acl,own) FROM pg_proc WHERE oid=r.sig::regprocedure)
  THEN RAISE EXCEPTION '% was not restored',r.sig; END IF;
 END LOOP;
END $patch$;
DROP FUNCTION periodic_private.sales_districts_v1(date,date);
COMMIT;
