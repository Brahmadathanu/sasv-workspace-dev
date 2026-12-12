-- Retire parallel SPE implementations. Preserve canonical valuation's original API name.
DROP FUNCTION public.fn_stock_purchase_value_summary(text,text,text,text,text,text) RESTRICT;
ALTER FUNCTION public.fn_stock_purchase_value_summary_canonical(text,text,text,text,text,text) RENAME TO fn_stock_purchase_value_summary;
DROP FUNCTION public.inv_explorer_overview_canonical_preview(text,text,text,text,text,text,integer,integer) RESTRICT;
DROP FUNCTION public.inv_explorer_overview_legacy_alias(text,text,text,text,text,text,integer,integer) RESTRICT;
DROP FUNCTION public.inv_explorer_consumption_canonical_preview(date,date,text,text,text,text,text,text,integer,integer,bigint) RESTRICT;
DROP FUNCTION public.fn_consumption_summary_filtered(date,date,text,text,text,integer,integer) RESTRICT;
DROP FUNCTION public.fn_consumption_summary_alias(date,date,text,text,text,integer,integer) RESTRICT;
DROP FUNCTION public.fn_consumption_monthly_filtered(integer,date,date) RESTRICT;
DROP FUNCTION public.fn_purchase_summary_filtered(date,date,text,text,text,integer,integer) RESTRICT;
DROP FUNCTION public.fn_rm_rms_stock_filtered(date,text,text,text,text,text,text,integer,integer) RESTRICT;
DROP FUNCTION public.fn_rm_rms_stock_filtered_count(date,text,text,text,text,text,text) RESTRICT;
NOTIFY pgrst, 'reload schema';
