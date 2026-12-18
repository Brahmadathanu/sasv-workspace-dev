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

ALTER TABLE public.rm_bom_header ADD COLUMN shared_sp_bom_id bigint REFERENCES public.sp_bom_header(id) ON DELETE RESTRICT;
COMMENT ON COLUMN public.rm_bom_header.shared_sp_bom_id IS 'Owner-governed link to sole authoritative semi-process recipe. Linked root metadata and lines are read through effective views; no independent local formula.';
CREATE VIEW public.v_rm_bom_header_effective WITH (security_invoker=true) AS
 SELECT h.id,h.product_id,
 CASE WHEN h.shared_sp_bom_id IS NULL THEN h.reference_output_qty ELSE s.reference_output_qty END reference_output_qty,
 CASE WHEN h.shared_sp_bom_id IS NULL THEN h.reference_output_uom_id ELSE s.reference_output_uom_id END reference_output_uom_id,
 h.notes,h.created_at,h.created_by,h.last_updated_at,h.last_updated_by,
 CASE WHEN h.shared_sp_bom_id IS NULL THEN h.process_loss_pct ELSE s.process_loss_pct END process_loss_pct,
 h.shared_sp_bom_id
 FROM public.rm_bom_header h LEFT JOIN public.sp_bom_header s ON s.id=h.shared_sp_bom_id;
CREATE VIEW public.v_rm_bom_line_effective WITH (security_invoker=true) AS
 SELECT l.id,l.rm_bom_id,l.line_no,l.stock_item_id,l.qty_per_reference_output,l.uom_id,l.wastage_pct,l.is_optional,l.remarks
 FROM public.rm_bom_line l JOIN public.rm_bom_header h ON h.id=l.rm_bom_id WHERE h.shared_sp_bom_id IS NULL
 UNION ALL
 SELECT -l.id,h.id,l.line_no,l.stock_item_id,l.qty_per_reference_output,l.uom_id,l.wastage_pct,l.is_optional,l.remarks
 FROM public.rm_bom_header h JOIN public.sp_bom_line l ON l.sp_bom_id=h.shared_sp_bom_id;
REVOKE ALL ON public.v_rm_bom_header_effective,public.v_rm_bom_line_effective FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v_rm_bom_header_effective,public.v_rm_bom_line_effective TO authenticated,service_role;

-- Read-only link guard: existing product editor may not accidentally create a second formulation.
CREATE FUNCTION app_private.shared_sp_bom_root_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $f$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.shared_sp_bom_id IS NOT NULL AND current_user <> (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.rm_bom_header'::regclass) THEN
     RAISE EXCEPTION 'Shared recipe assignment requires database custodian' USING ERRCODE='42501';
   END IF;
   IF NEW.shared_sp_bom_id IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM public.sp_bom_header s JOIN public.products p ON p.id=NEW.product_id JOIN public.inv_uom u ON u.id=s.reference_output_uom_id
     WHERE s.id=NEW.shared_sp_bom_id AND lower(trim(u.code))=lower(trim(p.uom_base))
       AND s.reference_output_qty=NEW.reference_output_qty AND s.reference_output_uom_id=NEW.reference_output_uom_id
       AND s.process_loss_pct IS NOT DISTINCT FROM NEW.process_loss_pct
       AND EXISTS(SELECT 1 FROM public.sp_bom_line l WHERE l.sp_bom_id=s.id)
     ) THEN RAISE EXCEPTION 'Shared recipe basis or lines unresolved'; END IF;
   RETURN NEW;
 ELSIF TG_OP='DELETE' THEN
   IF OLD.shared_sp_bom_id IS NOT NULL THEN RAISE EXCEPTION 'Linked recipe cannot be deleted by product BOM editor'; END IF;
   RETURN OLD;
 ELSE
   IF OLD.shared_sp_bom_id IS NOT NULL OR NEW.shared_sp_bom_id IS NOT NULL THEN RAISE EXCEPTION 'Linked recipe must be maintained through semi-process BOM'; END IF;
   RETURN NEW;
 END IF;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_root_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER shared_sp_bom_root_guard BEFORE INSERT OR UPDATE OR DELETE ON public.rm_bom_header FOR EACH ROW EXECUTE FUNCTION app_private.shared_sp_bom_root_guard();
CREATE FUNCTION app_private.shared_sp_bom_line_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $f$
BEGIN
 IF TG_OP<>'INSERT' THEN
   IF EXISTS(SELECT 1 FROM public.rm_bom_header WHERE id=OLD.rm_bom_id AND shared_sp_bom_id IS NOT NULL) THEN RAISE EXCEPTION 'Independent formula forbidden for shared recipe'; END IF;
 END IF;
 IF TG_OP<>'DELETE' THEN
   IF EXISTS(SELECT 1 FROM public.rm_bom_header WHERE id=NEW.rm_bom_id AND shared_sp_bom_id IS NOT NULL) THEN RAISE EXCEPTION 'Independent formula forbidden for shared recipe'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_line_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER shared_sp_bom_line_guard BEFORE INSERT OR UPDATE OR DELETE ON public.rm_bom_line FOR EACH ROW EXECUTE FUNCTION app_private.shared_sp_bom_line_guard();

-- Change relation sources only; no formula, priority or permission policy change.
-- Existing views' ownership, grants, column types and options must be preserved.
DO $rewrite$
DECLARE v text; d text; f regprocedure;
BEGIN
 FOREACH v IN ARRAY ARRAY['public.v_batch_canonical_in_process','public.v_batch_rm_requirement','public.v_mrp_rm_by_batch','public.v_mrp_rm_trace_batch','public.v_picker_products','public.v_product_rm_requirement_unit','public.v_wip_expected_output_base'] LOOP
   d:=pg_get_viewdef(v::regclass,true);
   d:=regexp_replace(d,'(public\.)?\mrm_bom_header\M','public.v_rm_bom_header_effective','g');
   d:=regexp_replace(d,'(public\.)?\mrm_bom_line\M','public.v_rm_bom_line_effective','g');
   EXECUTE format('CREATE OR REPLACE VIEW %s AS %s',v,d);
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
