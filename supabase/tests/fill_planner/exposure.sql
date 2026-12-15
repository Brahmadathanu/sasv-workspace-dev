-- Same session as cohort.sql. Each product has all six strictly increasing budgets.
CREATE TEMP VIEW exposure AS
SELECT pid, bulk, (result->>'residual_bulk')::numeric residual,
  (result->>'target_mos')::numeric target, (result->>'item') item,
  (result->>'uom_base') uom, r.*,
  (ARRAY[.05,.25,1,2,4,10])[dense_rank() OVER (PARTITION BY pid ORDER BY bulk)] multiplier
FROM timings CROSS JOIN LATERAL jsonb_to_recordset(result->'rows')
 r(sku_id bigint,region_code text,stock numeric,demand numeric,pack numeric,
   "auto" numeric,"limit" numeric,cap_mos numeric,pre_mos numeric,post_mos numeric);

SELECT multiplier, count(*) FILTER (WHERE stock>12*demand) existing,
  count(*) FILTER (WHERE stock<=12*demand) crossed,
  count(*) FILTER (WHERE target>12) high_target,
  sum("auto") FILTER (WHERE stock>12*demand) added_to_existing,
  sum(stock+"auto"-12*demand) FILTER (WHERE stock<=12*demand) new_excess,
  max(post_mos) peak
FROM exposure WHERE "auto">0 AND post_mos>12 GROUP BY multiplier ORDER BY multiplier;

-- Compute preceding seed consumption for each miss from actual feasible winners.
WITH seeded AS (
  SELECT *,coalesce(sum(pack) FILTER (WHERE "auto">0) OVER (
    PARTITION BY pid,bulk ORDER BY demand DESC,pack,sku_id,region_code
    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) prior
  FROM exposure WHERE stock<=0 AND demand>0
)
SELECT multiplier,pid,sku_id,region_code,demand,bulk,pack,prior,residual,
  CASE WHEN "limit"=0 THEN 'safeguard' WHEN pack>bulk THEN 'starting bulk'
       WHEN pack>bulk-prior THEN 'competing shortages' ELSE 'investigate' END cause
FROM seeded WHERE "auto"=0 ORDER BY pid,multiplier,sku_id,region_code;
