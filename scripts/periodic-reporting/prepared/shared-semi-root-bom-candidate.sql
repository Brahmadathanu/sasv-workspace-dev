-- PREPARED ONLY. DO NOT DEPLOY before isolated PG16/17, ACL and consumer acceptance.
-- Owner approved shared semi-process source; root header retains independent product identity.
-- Formula is never copied. Physical RM header fields satisfy legacy NOT NULL constraints;
-- canonical read-through uses real SP values. Clients must read effective source and cannot edit linked header.
BEGIN;
SET LOCAL search_path = pg_catalog,public,pg_temp;
DO $pre$
BEGIN
 IF md5(pg_get_viewdef('public.v_batch_canonical_in_process'::regclass,true)) <> '5e5a3a48e4471c81d2615ceabe54265c' THEN RAISE EXCEPTION 'View preimage drift: v_batch_canonical_in_process'; END IF;
 IF md5(pg_get_viewdef('public.v_batch_rm_requirement'::regclass,true)) <> '16729655bd072a006f6bc8c3bd09236d' THEN RAISE EXCEPTION 'View preimage drift: v_batch_rm_requirement'; END IF;
 IF md5(pg_get_viewdef('public.v_mrp_rm_by_batch'::regclass,true)) <> '5d088a29b28a87c007e81767969e0740' THEN RAISE EXCEPTION 'View preimage drift: v_mrp_rm_by_batch'; END IF;
 IF md5(pg_get_viewdef('public.v_mrp_rm_trace_batch'::regclass,true)) <> '0ffb8cabb1c949e1e587a2e7c97a941c' THEN RAISE EXCEPTION 'View preimage drift: v_mrp_rm_trace_batch'; END IF;
 IF md5(pg_get_viewdef('public.v_picker_products'::regclass,true)) <> 'd1d2c1e34601679304b7706e20ba33bb' THEN RAISE EXCEPTION 'View preimage drift: v_picker_products'; END IF;
 IF md5(pg_get_viewdef('public.v_product_rm_requirement_unit'::regclass,true)) <> '071c6c258b70fb7b658884d12cbae013' THEN RAISE EXCEPTION 'View preimage drift: v_product_rm_requirement_unit'; END IF;
 IF md5(pg_get_viewdef('public.v_wip_expected_output_base'::regclass,true)) <> '744d1b8d2563748a43fb6902ae3e7247' THEN RAISE EXCEPTION 'View preimage drift: v_wip_expected_output_base'; END IF;
 IF md5(pg_get_functiondef('costing.fn_preview_canonical_rm_loss_boundary(bigint)'::regprocedure)) <> 'eda0332427f477959494fd41bb8a5983' THEN RAISE EXCEPTION 'Function preimage drift: costing.fn_preview_canonical_rm_loss_boundary'; END IF;
 IF md5(pg_get_functiondef('costing.fn_preview_standard_batch_net_output(bigint)'::regprocedure)) <> 'ff15db4841f2c5f094aa6cd9a79cda3b' THEN RAISE EXCEPTION 'Function preimage drift: costing.fn_preview_standard_batch_net_output'; END IF;
 IF md5(pg_get_functiondef('costing.fn_route_batch_charge(bigint,numeric,text,date)'::regprocedure)) <> '9c65d50b189eb024b9d33d6d41ba472e' THEN RAISE EXCEPTION 'Function preimage drift: costing.fn_route_batch_charge'; END IF;
 IF md5(pg_get_functiondef('costing.fn_validate_internal_material_source_lineage(bigint)'::regprocedure)) <> '52de097869eeb15a634f1fec7b1dd772' THEN RAISE EXCEPTION 'Function preimage drift: costing.fn_validate_internal_material_source_lineage'; END IF;
 IF md5(pg_get_functiondef('public.ei_production_performance(text,date,date,bigint,integer,integer,boolean,text,jsonb)'::regprocedure)) <> '72f0a8fed320e0bfd4cce90ac845db3b' THEN RAISE EXCEPTION 'Function preimage drift: public.ei_production_performance'; END IF;
 IF md5(pg_get_functiondef('public.fn_run_mrp_rm_plan(uuid,date,date)'::regprocedure)) <> '92d7b98e7a7042e712da8698fe339b99' THEN RAISE EXCEPTION 'Function preimage drift: public.fn_run_mrp_rm_plan'; END IF;
 IF md5(pg_get_functiondef('public.mrp_rm_plan_rebuild_month(date)'::regprocedure)) <> '4e8211e88d975f712be74b39e1566170' THEN RAISE EXCEPTION 'Function preimage drift: public.mrp_rm_plan_rebuild_month'; END IF;
 IF md5(pg_get_functiondef('public.rpc_get_current_material_foundation_diagnosis(bigint,bigint)'::regprocedure)) <> '5f2001aaa496fbfd5af434ecf19d1119' THEN RAISE EXCEPTION 'Function preimage drift: public.rpc_get_current_material_foundation_diagnosis'; END IF;
 IF EXISTS(SELECT 1 FROM public.rm_bom_line WHERE id<=0) OR EXISTS(SELECT 1 FROM public.sp_bom_line WHERE id<=0) THEN RAISE EXCEPTION 'Line key namespace collision'; END IF;
END $pre$;

-- Execute the exact shared core, also exercised by the disposable fixture.
\ir shared-semi-root-bom-core.sql

-- Change relation sources only; no formula, priority or permission policy change.
-- Existing views' ownership, grants, column types and options must be preserved.
DO $rewrite$
DECLARE v text; d text; f regprocedure; opts text;
BEGIN
 FOREACH v IN ARRAY ARRAY['public.v_batch_canonical_in_process','public.v_batch_rm_requirement','public.v_mrp_rm_by_batch','public.v_mrp_rm_trace_batch','public.v_picker_products','public.v_product_rm_requirement_unit','public.v_wip_expected_output_base'] LOOP
   d:=pg_get_viewdef(v::regclass,true);
   d:=regexp_replace(d,'(public\.)?\mrm_bom_header\M','public.v_rm_bom_header_effective','g');
   d:=regexp_replace(d,'(public\.)?\mrm_bom_line\M','public.v_rm_bom_line_effective','g');
   SELECT array_to_string(reloptions,', ') INTO opts FROM pg_class WHERE oid=v::regclass;
   EXECUTE format('CREATE OR REPLACE VIEW %s%s AS %s',v,CASE WHEN opts IS NULL THEN '' ELSE ' WITH ('||opts||')' END,d);
 END LOOP;
 FOREACH f IN ARRAY ARRAY['costing.fn_preview_canonical_rm_loss_boundary(bigint)'::regprocedure,'costing.fn_preview_standard_batch_net_output(bigint)'::regprocedure,'costing.fn_route_batch_charge(bigint,numeric,text,date)'::regprocedure,'costing.fn_validate_internal_material_source_lineage(bigint)'::regprocedure,'public.ei_production_performance(text,date,date,bigint,integer,integer,boolean,text,jsonb)'::regprocedure,'public.fn_run_mrp_rm_plan(uuid,date,date)'::regprocedure,'public.mrp_rm_plan_rebuild_month(date)'::regprocedure,'public.rpc_get_current_material_foundation_diagnosis(bigint,bigint)'::regprocedure] LOOP
   d:=pg_get_functiondef(f);
   d:=regexp_replace(d,'(public\.)?\mrm_bom_header\M','public.v_rm_bom_header_effective','g');
   d:=regexp_replace(d,'(public\.)?\mrm_bom_line\M','public.v_rm_bom_line_effective','g');
   EXECUTE d;
 END LOOP;
END $rewrite$;

-- Scope-specific approved link; lookup and verify exact owner and basis instead of hardcoding generated IDs.
DO $link$
DECLARE v_product bigint; v_source bigint; v_row bigint;
BEGIN
 SELECT id INTO STRICT v_product FROM public.products WHERE item='Vatharakshasan Podi' AND status='Active' AND uom_base='Kg';
 SELECT h.id INTO STRICT v_source FROM public.sp_bom_header h JOIN public.inv_stock_item i ON i.id=h.owner_item_id JOIN public.inv_uom u ON u.id=h.reference_output_uom_id WHERE i.name='Artiban Melmarunnu' AND i.active AND h.reference_output_qty=33 AND h.process_loss_pct=0 AND u.code='Kg';
 IF (SELECT count(*) FROM public.sp_bom_line WHERE sp_bom_id=v_source AND NOT is_optional)<>15 OR (SELECT count(*) FROM public.sp_bom_line WHERE sp_bom_id=v_source)<>15 THEN RAISE EXCEPTION 'Source formula drift'; END IF;
 IF EXISTS(SELECT 1 FROM public.rm_bom_header WHERE product_id=v_product) THEN RAISE EXCEPTION 'Product already has a root BOM'; END IF;
 INSERT INTO public.rm_bom_header(product_id,reference_output_qty,reference_output_uom_id,process_loss_pct,notes,shared_sp_bom_id)
 SELECT v_product,reference_output_qty,reference_output_uom_id,process_loss_pct,'Owner approved 18 Dec 2026: same preparation as Artiban Melmarunnu; shared semi-process recipe',id FROM public.sp_bom_header WHERE id=v_source RETURNING id INTO v_row;
 IF (SELECT count(*) FROM public.v_rm_bom_line_effective WHERE rm_bom_id=v_row)<>15 OR EXISTS(SELECT 1 FROM public.rm_bom_line WHERE rm_bom_id=v_row) THEN RAISE EXCEPTION 'Single-source linked root verification failed'; END IF;
END $link$;
-- Additional required acceptance is deliberately not implemented here. Do not apply to production.
ROLLBACK;
