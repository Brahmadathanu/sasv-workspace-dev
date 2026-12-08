-- Let the opt-in preview functions use the new selective index probes.
-- No statement budget changes.
ALTER FUNCTION public.inv_explorer_consumption_canonical_preview(date,date,text,text,text,text,text,text,integer,integer,bigint) SET enable_nestloop TO 'on';
ALTER FUNCTION public.inv_material_rates_canonical_preview(text,bigint) SET enable_nestloop TO 'on';
ALTER FUNCTION public.proc_pec_ccf_pr_canonical_preview(bigint) SET enable_nestloop TO 'on';
ALTER FUNCTION public.proc_pec_inventory_plan_preview(text,date,date,integer,text,text,boolean) SET enable_nestloop TO 'on';
ALTER FUNCTION public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) SET enable_nestloop TO 'on';
