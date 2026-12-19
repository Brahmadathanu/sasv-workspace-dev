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
   IF NEW.shared_sp_bom_id IS NOT NULL THEN
     IF current_setting('transaction_isolation') NOT IN ('read committed','read uncommitted') THEN
       RAISE EXCEPTION 'Shared recipe maintenance requires read committed isolation' USING ERRCODE='25001';
     END IF;
     PERFORM pg_advisory_xact_lock(190641,1274);
   END IF;
   IF NEW.shared_sp_bom_id IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM public.sp_bom_header s JOIN public.products p ON p.id=NEW.product_id JOIN public.inv_uom u ON u.id=s.reference_output_uom_id
     WHERE s.id=NEW.shared_sp_bom_id AND lower(trim(u.code))=lower(trim(p.uom_base))
       AND s.reference_output_qty=NEW.reference_output_qty AND s.reference_output_uom_id=NEW.reference_output_uom_id
       AND s.process_loss_pct=0 AND NEW.process_loss_pct=0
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
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $f$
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

-- Linked source can evolve in quantity and ingredient detail, but not in identity, UOM
-- or loss interpretation until all consuming engines agree on the nonzero-loss convention.
CREATE FUNCTION app_private.shared_sp_bom_source_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $f$
BEGIN
 IF EXISTS(SELECT 1 FROM public.rm_bom_header WHERE shared_sp_bom_id=OLD.id)
    AND (NEW.owner_item_id IS DISTINCT FROM OLD.owner_item_id OR
         NEW.reference_output_uom_id IS DISTINCT FROM OLD.reference_output_uom_id OR
         NEW.process_loss_pct IS DISTINCT FROM OLD.process_loss_pct)
 THEN RAISE EXCEPTION 'Linked source identity, UOM or loss needs governed change'; END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_source_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER shared_sp_bom_source_guard BEFORE UPDATE ON public.sp_bom_header FOR EACH ROW EXECUTE FUNCTION app_private.shared_sp_bom_source_guard();

CREATE FUNCTION app_private.shared_sp_bom_source_lines_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $f$
DECLARE v_id bigint;
BEGIN
 IF TG_OP='DELETE' OR TG_OP='UPDATE' THEN
   v_id:=OLD.sp_bom_id;
   IF EXISTS(SELECT 1 FROM public.rm_bom_header WHERE shared_sp_bom_id=v_id)
      AND NOT EXISTS(SELECT 1 FROM public.sp_bom_line WHERE sp_bom_id=v_id)
   THEN RAISE EXCEPTION 'Linked source cannot be empty'; END IF;
 END IF;
 IF TG_OP<>'DELETE' THEN
   IF EXISTS(SELECT 1 FROM public.rm_bom_header h JOIN public.sp_bom_header s ON s.id=h.shared_sp_bom_id
       JOIN public.sp_bom_line l ON l.sp_bom_id=s.id
       WHERE s.id=NEW.sp_bom_id AND l.stock_item_id=s.owner_item_id)
   THEN RAISE EXCEPTION 'Linked source cannot consume itself'; END IF;
 END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_source_lines_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE CONSTRAINT TRIGGER shared_sp_bom_source_lines_guard AFTER INSERT OR UPDATE OR DELETE ON public.sp_bom_line
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.shared_sp_bom_source_lines_guard();


-- Serialize recipe-graph edits and link creation. Read committed is required so that
-- the deferred graph check observes prior committed writers after the lock wait.
-- This lock is isolated to recipe maintenance, never planning reads.
CREATE FUNCTION app_private.shared_sp_bom_graph_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $f$
BEGIN
 IF current_setting('transaction_isolation') NOT IN ('read committed','read uncommitted') THEN
   RAISE EXCEPTION 'Shared recipe maintenance requires read committed isolation' USING ERRCODE='25001';
 END IF;
 PERFORM pg_advisory_xact_lock(190641,1274);
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_graph_lock() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER shared_sp_bom_graph_lock BEFORE INSERT OR UPDATE OR DELETE ON public.sp_bom_header FOR EACH STATEMENT EXECUTE FUNCTION app_private.shared_sp_bom_graph_lock();
CREATE TRIGGER shared_sp_bom_graph_lock BEFORE INSERT OR UPDATE OR DELETE ON public.sp_bom_line FOR EACH STATEMENT EXECUTE FUNCTION app_private.shared_sp_bom_graph_lock();

-- Validate the entire transitive graph. Existing unrelated recipes are not changed.
CREATE FUNCTION app_private.shared_sp_bom_graph_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $f$
DECLARE bad boolean;
BEGIN
 WITH RECURSIVE walk AS (
  SELECT DISTINCT s.id,s.owner_item_id,ARRAY[s.owner_item_id]::bigint[] path,false cycle,0 depth
  FROM public.rm_bom_header h JOIN public.sp_bom_header s ON s.id=h.shared_sp_bom_id
  UNION ALL
  SELECT s.id,s.owner_item_id,w.path||s.owner_item_id,s.owner_item_id=ANY(w.path),w.depth+1
  FROM walk w JOIN public.sp_bom_line l ON l.sp_bom_id=w.id
  JOIN public.sp_bom_header s ON s.owner_item_id=l.stock_item_id
  WHERE NOT w.cycle AND w.depth<40
 )
 SELECT EXISTS(
   SELECT 1 FROM walk w WHERE w.cycle OR w.depth>=40
     OR (SELECT count(*) FROM public.sp_bom_header s WHERE s.owner_item_id=w.owner_item_id)<>1
     OR NOT EXISTS(SELECT 1 FROM public.sp_bom_line l WHERE l.sp_bom_id=w.id AND NOT l.is_optional)
     OR EXISTS(SELECT 1 FROM public.sp_bom_line l WHERE l.sp_bom_id=w.id AND
                   (l.id<=0 OR l.qty_per_reference_output IS NULL OR l.qty_per_reference_output<=0))
 ) INTO bad;
 IF bad THEN RAISE EXCEPTION 'Shared recipe graph has cyclic, ambiguous or invalid ingredient evidence'; END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_graph_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE CONSTRAINT TRIGGER shared_sp_bom_graph_guard AFTER INSERT OR UPDATE OR DELETE ON public.sp_bom_line DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.shared_sp_bom_graph_guard();
CREATE CONSTRAINT TRIGGER shared_sp_bom_graph_guard AFTER INSERT OR UPDATE OR DELETE ON public.sp_bom_header DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.shared_sp_bom_graph_guard();
CREATE CONSTRAINT TRIGGER shared_sp_bom_graph_guard AFTER INSERT ON public.rm_bom_header DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.shared_sp_bom_id IS NOT NULL) EXECUTE FUNCTION app_private.shared_sp_bom_graph_guard();

-- A reachable nested recipe must not disappear and silently become purchased RM.
CREATE FUNCTION app_private.shared_sp_bom_nested_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $f$
DECLARE referenced boolean;
BEGIN
 IF TG_OP='UPDATE' AND NEW.owner_item_id IS NOT DISTINCT FROM OLD.owner_item_id THEN RETURN NEW; END IF;
 WITH RECURSIVE reach(id,owner_item_id) AS (
  SELECT s.id,s.owner_item_id FROM public.rm_bom_header h JOIN public.sp_bom_header s ON s.id=h.shared_sp_bom_id
  UNION
  SELECT s.id,s.owner_item_id FROM reach r JOIN public.sp_bom_line l ON l.sp_bom_id=r.id JOIN public.sp_bom_header s ON s.owner_item_id=l.stock_item_id
 )
 SELECT EXISTS(SELECT 1 FROM reach WHERE id=OLD.id) AND NOT EXISTS(SELECT 1 FROM public.rm_bom_header WHERE shared_sp_bom_id=OLD.id) INTO referenced;
 IF referenced THEN RAISE EXCEPTION 'Linked nested recipe requires governed route change'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_nested_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER zz_shared_sp_bom_nested_guard BEFORE UPDATE OR DELETE ON public.sp_bom_header FOR EACH ROW EXECUTE FUNCTION app_private.shared_sp_bom_nested_guard();

CREATE FUNCTION app_private.shared_sp_bom_truncate_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $f$
BEGIN
 PERFORM pg_advisory_xact_lock(190641,1274);
 IF EXISTS(SELECT 1 FROM public.rm_bom_header WHERE shared_sp_bom_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Linked recipe tables cannot be truncated';
 END IF;
 RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION app_private.shared_sp_bom_truncate_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER shared_sp_bom_truncate_guard BEFORE TRUNCATE ON public.sp_bom_header FOR EACH STATEMENT EXECUTE FUNCTION app_private.shared_sp_bom_truncate_guard();
CREATE TRIGGER shared_sp_bom_truncate_guard BEFORE TRUNCATE ON public.sp_bom_line FOR EACH STATEMENT EXECUTE FUNCTION app_private.shared_sp_bom_truncate_guard();
CREATE TRIGGER shared_sp_bom_truncate_guard BEFORE TRUNCATE ON public.rm_bom_header FOR EACH STATEMENT EXECUTE FUNCTION app_private.shared_sp_bom_truncate_guard();
CREATE TRIGGER shared_sp_bom_truncate_guard BEFORE TRUNCATE ON public.rm_bom_line FOR EACH STATEMENT EXECUTE FUNCTION app_private.shared_sp_bom_truncate_guard();
