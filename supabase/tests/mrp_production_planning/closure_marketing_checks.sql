INSERT INTO forecast_marketing_monthly_target VALUES
 (1,1,'2026-12-01',1,150,repeat('a',32)), (2,1,'2026-12-01',1,30,repeat('a',32)),
 (3,1,'2026-12-01',1,30,repeat('a',32)), (4,1,'2026-12-01',1,30,repeat('a',32));
DO $$
BEGIN
 IF (SELECT array_agg(demand_effective ORDER BY godown_id) FROM v_forecast_baseline_effective WHERE sku_id=1)
      IS DISTINCT FROM ARRAY[90,60]::numeric[] THEN RAISE EXCEPTION 'Regional uplift or legacy exclusion failed'; END IF;
 IF (SELECT demand_effective FROM v_forecast_baseline_effective WHERE sku_id=2 AND month_start='2026-12-01')
      IS DISTINCT FROM 30::numeric THEN RAISE EXCEPTION 'Fallback godown did not receive target'; END IF;
 IF (SELECT demand_effective FROM v_forecast_baseline_effective WHERE sku_id=2 AND month_start='2026-11-01')
      IS DISTINCT FROM 18::numeric THEN RAISE EXCEPTION 'Historical override did not apply'; END IF;
 IF EXISTS(SELECT FROM v_forecast_baseline_effective WHERE sku_id IN (3,4)) THEN RAISE EXCEPTION 'Ineligible Marketing uplift'; END IF;
 UPDATE sku_forecast_monthly_base SET y_hat=y_hat*2;
 IF (SELECT sum(demand_effective) FROM v_forecast_baseline_effective WHERE sku_id=1)
      IS DISTINCT FROM 200::numeric THEN RAISE EXCEPTION 'Fixed-delta drift'; END IF;
 IF (SELECT count(*) FROM forecast_demand_overrides) <> 2 THEN RAISE EXCEPTION 'Override history changed'; END IF;
END $$;
