-- Post-rollback assertions on the disposable fixture: candidate objects gone, pre-image behaviour back, data intact.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='is_traded_product') THEN RAISE EXCEPTION 'column still present'; END IF;
 IF to_regprocedure('public.sku_alias_identity(text)') IS NOT NULL OR to_regprocedure('app_private.fn_reject_traded_manufacturing_write()') IS NOT NULL
    OR to_regprocedure('app_private.fn_traded_reclassification_blockers(integer)') IS NOT NULL THEN RAISE EXCEPTION 'candidate function still present'; END IF;
 IF (SELECT count(*) FROM pg_trigger WHERE tgname='trg_ei_traded_product_manufacturing_guard')<>0 THEN RAISE EXCEPTION 'guard trigger still present'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('rpc_create_product','rpc_update_product'))<>2 THEN RAISE EXCEPTION 'writer overloads wrong'; END IF;
 IF NOT has_function_privilege('authenticated','public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text)','execute')
    OR has_function_privilege('anon','public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text)','execute') THEN RAISE EXCEPTION 'ACL not restored'; END IF;
 IF (SELECT count(*) FROM public.sku_stock_snapshot)<>2 OR (SELECT count(*) FROM public.sku_aliases)<>1 OR (SELECT count(*) FROM public.product_master_audit)<8 THEN RAISE EXCEPTION 'data changed by rollback'; END IF;
 IF pg_get_viewdef('public.v_stock_to_ids'::regclass) !~ 'f_norm_key' OR pg_get_viewdef('public.v_product_bulk_consolidated_effective'::regclass) ~ 'is_traded_product' THEN RAISE EXCEPTION 'views not restored'; END IF;
 IF pg_get_functiondef('public.stock_checker_query(jsonb,integer,integer,text,text)'::regprocedure) ~ 'is_traded_product|f_traded' THEN RAISE EXCEPTION 'stock_checker_query not restored'; END IF;
 IF jsonb_array_length(costing.fn_sku_activation_missing_items(1000)->'missing') <> 0 THEN RAISE EXCEPTION 'manufactured activation helper changed'; END IF;
 RAISE NOTICE 'EI_FINAL_CLOSURE_641_POSTROLLBACK_PASS';
END $$;
