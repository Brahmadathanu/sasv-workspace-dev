-- Rollback of 20261231100000_periodic_fg_priority_skus: restores the exact function that 20261231090000 installed (md5 checked before and after).
-- Refuses when the change is not installed or the function has been changed since.  Run this before management-indicators-rollback.sql, never after it.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $patch$
DECLARE f regprocedure:='public.get_mis_finished_goods_scope_analytics(text,text,text)'::regprocedure; d text:=pg_get_functiondef(f); a text:=$a$             GROUP BY q.ord,q.code,q.name) x)),
    'priority_skus',(WITH p AS (
        SELECT s.sku_id,s.item,s.pack_size,s.uom,s.is_traded,s.stock_overall,l.market,l.st,l.fc FROM s LEFT JOIN public.v_sku_mrp_current m ON m.sku_id=s.sku_id
         CROSS JOIN LATERAL (SELECT NOT s.shade_flag AND m.mrp_ik IS NOT NULL AND m.mrp_ok IS NOT NULL split) z
         CROSS JOIN LATERAL (VALUES ('ALL',NOT z.split,s.stock_overall,s.forecast_overall),('KERALA',z.split,s.stock_ik+s.stock_kkd,s.forecast_ik+s.forecast_kkd),
           ('OUTSIDE_KERALA',z.split,s.stock_ok,s.forecast_ok)) l(market,used,st,fc) WHERE l.used),
       c AS MATERIALIZED (SELECT p.*,CASE WHEN fc>0 AND st=0 THEN 'OUT_OF_STOCK' WHEN fc>0 AND st>0 AND round(st/fc,3)<1 THEN 'LOW' WHEN fc>0 AND st<0 THEN 'NEGATIVE'
           WHEN (st IS NULL AND (fc IS NULL OR fc>0)) OR (fc IS NULL AND NOT is_traded) THEN 'NOT_ASSESSED' END state FROM p),
       k AS (SELECT sku_id,bool_or(state='OUT_OF_STOCK') o,bool_or(state='LOW') l,bool_or(state='NEGATIVE') n,bool_or(state='NOT_ASSESSED') u,bool_or(stock_overall=0) z FROM c GROUP BY sku_id)
      SELECT jsonb_build_object('contract','FG_PRIORITY_SKUS_V1','low_cover_months',1,'supply_rule','SAME_OR_UNKNOWN_MRP_ALL_GODOWNS_ELSE_KERALA_AND_OUTSIDE_KERALA_APART',
        'out_of_stock_skus',count(*) FILTER (WHERE o),'no_stock_anywhere_skus',count(*) FILTER (WHERE o AND z),'low_skus',count(*) FILTER (WHERE l AND o IS NOT TRUE),
        'negative_skus',count(*) FILTER (WHERE n),'not_assessed_skus',count(*) FILTER (WHERE u AND o IS NOT TRUE AND l IS NOT TRUE AND n IS NOT TRUE),
        'positions',(SELECT count(*) FROM c WHERE state IN ('OUT_OF_STOCK','LOW')),
        'rows',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.rank),'[]'::jsonb) FROM (SELECT row_number() OVER (ORDER BY fc-st DESC,fc DESC,item,sku_id,market) rank,sku_id,item,pack_size,uom,market,state,st stock,fc monthly_demand
           FROM c WHERE state IN ('OUT_OF_STOCK','LOW') ORDER BY fc-st DESC,fc DESC,item,sku_id,market LIMIT 30) t)) FROM k)
  ) INTO r;$a$; b text:=$b$             GROUP BY q.ord,q.code,q.name) x))
  ) INTO r;$b$; n int; acl text; own oid;
BEGIN
 IF md5(d)<>'16c5d0d72ff79a2fae799089e9e85d9b' THEN RAISE EXCEPTION '% is not the reviewed change (found %)',f,md5(d); END IF;
 SELECT proacl::text,proowner INTO acl,own FROM pg_proc WHERE oid=f;
 n:=(length(d)-length(replace(d,a,'')))/length(a);
 IF n<>1 THEN RAISE EXCEPTION 'anchor found % times, expected once',n; END IF;
 EXECUTE replace(d,a,b);
 IF md5(pg_get_functiondef(f))<>'c44305dae6925f12cc5090634cbea98f' OR (SELECT (proacl::text,proowner) IS DISTINCT FROM (acl,own) FROM pg_proc WHERE oid=f) THEN RAISE EXCEPTION '% was not replaced as reviewed',f; END IF;
END $patch$;
COMMIT;
