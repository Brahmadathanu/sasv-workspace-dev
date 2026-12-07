-- Scoped historical previews need more than the default 8-second API execution budget.
-- Limit the exemption to the five IAM-gated, read-only preview entry points.
alter function public.proc_pec_inventory_plan_preview(text,date,date,integer,text,text,boolean) set statement_timeout='45s';
alter function public.inv_material_rates_canonical_preview(text,bigint) set statement_timeout='45s';
alter function public.inv_explorer_consumption_canonical_preview(date,date,text,text,text,text,text,text,integer,integer,bigint) set statement_timeout='45s';
alter function public.proc_pec_jit_mrp_plan_canonical_preview(date,date,boolean) set statement_timeout='45s';
alter function public.proc_pec_ccf_pr_canonical_preview(bigint) set statement_timeout='45s';
notify pgrst,'reload schema';
