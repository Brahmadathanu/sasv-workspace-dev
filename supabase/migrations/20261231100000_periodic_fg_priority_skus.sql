-- Periodic Reporting: named priority SKUs for the Finished Goods card (one additive key in one read-only function body).  Follows 20261231090000.
--
-- public.get_mis_finished_goods_scope_analytics gains one key, priority_skus (FG_PRIORITY_SKUS_V1), from the rows the function already reads (s) and the current MRPs.  Rules:
--   supply      : a SKU with the same MRP inside and outside Kerala is kept at one godown and moved when needed, so its stock and demand are taken over all godowns together.
--                 A SKU whose two MRPs differ is packed separately, so Outside Kerala is judged on its own, and Head Office Inside Kerala with Kozhikode together.
--                 A SKU without both MRPs is judged over all godowns, because nothing shows that its stock is separate;
--   MOS         : no new measure.  It is Stock Checker's own (stock / monthly forecast, three decimals; a godown without a forecast adds no demand; no MOS for traded products), read as
--                 mos_overall, as mos_ok, or for Inside Kerala with Kozhikode together, which is Fill Planner's IK region.  The acceptance requires the list to equal v_stock_checker;
--   out_of_stock: MOS zero.  low: stock above zero and MOS under one.  No forecast demand is never either;
--   counts      : distinct SKUs; a SKU out of stock in one market is not counted again as low.  Negative stock is counted apart, and so is a SKU that is not short on the forecasts on
--                 record while another forecast of the same market is missing (not_assessed);
--   rows        : the 30 largest shortfalls against one month of forecast demand, in packs.  Stock on hand only: nothing is said about batches in production.
-- Unchanged: every existing key and value (by_godown included), grants, owner, volatility, timeouts, tables, indexes and jobs.  A client that does not know the key ignores it.
-- Rollback: scripts/periodic-reporting/fg-priority-rollback.sql.  Acceptance: scripts/periodic-reporting/management-indicators-run.sh
BEGIN;
SET LOCAL lock_timeout='3s';
DO $patch$
DECLARE f regprocedure:='public.get_mis_finished_goods_scope_analytics(text,text,text)'::regprocedure; d text:=pg_get_functiondef(f); a text:=$a$             GROUP BY q.ord,q.code,q.name) x))
  ) INTO r;$a$; b text:=$b$             GROUP BY q.ord,q.code,q.name) x)),
    'priority_skus',(WITH p AS (
        SELECT s.sku_id,s.item,s.pack_size,s.uom,s.stock_overall,l.market,l.st,l.fc,l.part,CASE WHEN l.fc>0 THEN round(l.st/l.fc,3) END mos FROM s LEFT JOIN public.v_sku_mrp_current m ON m.sku_id=s.sku_id
         CROSS JOIN LATERAL (SELECT NOT s.shade_flag AND m.mrp_ik IS NOT NULL AND m.mrp_ok IS NOT NULL split) z
         CROSS JOIN LATERAL (VALUES ('ALL',NOT z.split,s.stock_overall,coalesce(s.forecast_ik,0)+coalesce(s.forecast_kkd,0)+coalesce(s.forecast_ok,0),s.forecast_overall IS NULL),
           ('KERALA',z.split,s.stock_ik+s.stock_kkd,coalesce(s.forecast_ik,0)+coalesce(s.forecast_kkd,0),s.forecast_ik+s.forecast_kkd IS NULL),
           ('OUTSIDE_KERALA',z.split,s.stock_ok,coalesce(s.forecast_ok,0),s.forecast_ok IS NULL)) l(market,used,st,fc,part) WHERE l.used AND s.is_traded IS NOT TRUE),
       c AS MATERIALIZED (SELECT p.*,CASE WHEN fc>0 AND st=0 THEN 'OUT_OF_STOCK' WHEN st>0 AND mos<1 THEN 'LOW' WHEN fc>0 AND st<0 THEN 'NEGATIVE'
           WHEN part OR (st IS NULL AND fc>0) THEN 'NOT_ASSESSED' END state FROM p),
       k AS (SELECT sku_id,bool_or(state='OUT_OF_STOCK') o,bool_or(state='LOW') l,bool_or(state='NEGATIVE') n,bool_or(state='NOT_ASSESSED') u,bool_or(stock_overall=0) z FROM c GROUP BY sku_id)
      SELECT jsonb_build_object('contract','FG_PRIORITY_SKUS_V1','mos_basis','STOCK_CHECKER','low_mos_below',1,'supply_rule','SAME_OR_UNKNOWN_MRP_ALL_GODOWNS_ELSE_KERALA_AND_OUTSIDE_KERALA_APART',
        'out_of_stock_skus',count(*) FILTER (WHERE o),'no_stock_anywhere_skus',count(*) FILTER (WHERE o AND z),'low_skus',count(*) FILTER (WHERE l AND o IS NOT TRUE),
        'negative_skus',count(*) FILTER (WHERE n),'not_assessed_skus',count(*) FILTER (WHERE u AND o IS NOT TRUE AND l IS NOT TRUE AND n IS NOT TRUE),
        'positions',(SELECT count(*) FROM c WHERE state IN ('OUT_OF_STOCK','LOW')),
        'rows',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.rank),'[]'::jsonb) FROM (SELECT row_number() OVER (ORDER BY fc-st DESC,fc DESC,item,sku_id,market) rank,sku_id,item,pack_size,uom,market,state,st stock,fc monthly_demand,mos
           FROM c WHERE state IN ('OUT_OF_STOCK','LOW') ORDER BY fc-st DESC,fc DESC,item,sku_id,market LIMIT 30) t)) FROM k)
  ) INTO r;$b$; n int; acl text; own oid;
BEGIN
 IF md5(d)<>'c44305dae6925f12cc5090634cbea98f' THEN RAISE EXCEPTION '% is not the reviewed preimage (found %)',f,md5(d); END IF;
 SELECT proacl::text,proowner INTO acl,own FROM pg_proc WHERE oid=f;
 n:=(length(d)-length(replace(d,a,'')))/length(a);
 IF n<>1 THEN RAISE EXCEPTION 'anchor found % times, expected once',n; END IF;
 EXECUTE replace(d,a,b);
 IF md5(pg_get_functiondef(f))<>'c8c43acc86100042f1a517b886e95302' OR (SELECT (proacl::text,proowner) IS DISTINCT FROM (acl,own) FROM pg_proc WHERE oid=f) THEN RAISE EXCEPTION '% was not replaced as reviewed',f; END IF;
END $patch$;
COMMIT;
