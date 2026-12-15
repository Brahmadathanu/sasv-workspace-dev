-- psql, after restoring the saved legacy definition in the same transaction.
DROP FUNCTION public.calc_fill_plan(bigint,numeric,jsonb,jsonb);
DROP FUNCTION app_private.fill_result(bigint,numeric,jsonb,jsonb);
DROP FUNCTION app_private.fill_allocate(jsonb,numeric);
-- Only for explicit approval of full ACL rollback to the audited pre-state.
DROP POLICY mrp_plm_fill_plan_monthly_authenticated_read ON public.mrp_plm_fill_plan_monthly;
DROP POLICY sku_forecast_monthly_base_authenticated_read ON public.sku_forecast_monthly_base;
CREATE POLICY mrp_plm_fill_plan_monthly_authenticated_crud ON public.mrp_plm_fill_plan_monthly
 FOR ALL TO authenticated USING ((SELECT auth.uid()) IS NOT NULL) WITH CHECK ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY sku_forecast_monthly_base_authenticated_crud ON public.sku_forecast_monthly_base
 FOR ALL TO authenticated USING ((SELECT auth.uid()) IS NOT NULL) WITH CHECK ((SELECT auth.uid()) IS NOT NULL);
GRANT INSERT,UPDATE,DELETE ON public.mrp_plm_fill_plan_monthly,public.sku_forecast_monthly_base TO authenticated;
GRANT EXECUTE ON FUNCTION public.mrp_plm_fill_plan_rebuild_range_fast(date,date,bigint[],boolean,boolean),
  public.forecast_upsert_monthly_base(jsonb,bigint) TO authenticated;
