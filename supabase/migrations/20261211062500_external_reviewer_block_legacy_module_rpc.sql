-- External reviewer module View grants only authorise the curated ERP review RPC.
-- Deny original privileged route/cost/log RPC checks even when reviewer has module View.
-- Preserve original authorization semantics for internal staff identities.
BEGIN;
CREATE OR REPLACE FUNCTION public.app_has_permission(p_target text,p_mode text DEFAULT 'view'::text)
RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path=pg_catalog,public
AS $function$
DECLARE v_uid uuid:=auth.uid();
BEGIN
 IF v_uid IS NULL THEN RETURN false; END IF;
 IF public.app_is_external_reviewer() AND p_target IN (
   'module:production-route-manager','module:costing-control-center',
   'module:material-cost-manager','module:cost-build-manager',
   'module:view-logs','module:wip-stock'
 ) THEN RETURN false; END IF;
 RETURN public.app_has_permission_core(v_uid,p_target,p_mode);
END;
$function$;

CREATE OR REPLACE FUNCTION public.require_permission(p_target text,p_need_edit boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public
AS $function$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE='42501'; END IF;
 IF public.app_is_external_reviewer() AND p_target IN (
   'module:production-route-manager','module:costing-control-center',
   'module:material-cost-manager','module:cost-build-manager',
   'module:view-logs','module:wip-stock'
 ) THEN
   RAISE EXCEPTION 'Original operational RPC is not available to external reviewers' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.user_permissions_canonical upc
   WHERE upc.user_id=auth.uid() AND upc.target=p_target
     AND upc.can_view AND (NOT p_need_edit OR upc.can_edit)
 ) THEN
  RAISE EXCEPTION 'Permission denied for % (edit=%)',p_target,p_need_edit USING ERRCODE='42501';
 END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_costing_view_allowed()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public
AS $function$
 SELECT NOT public.app_is_external_reviewer() AND (
   current_user=ANY(ARRAY['postgres','service_role']::name[])
   OR public.app_has_permission('module:costing-control-center','view')
   OR public.app_has_permission('module:cost-build-manager','view')
   OR public.app_has_permission('module:cost-sheet-review','view')
   OR public.app_has_permission('module:material-cost-manager','view')
 );
$function$;

CREATE OR REPLACE FUNCTION public.fn_costing_personnel_view_allowed()
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public
AS $function$
 SELECT NOT public.app_is_external_reviewer() AND (
   current_user=ANY(ARRAY['postgres','service_role']::name[])
   OR (public.app_has_permission('module:cost-build-manager','view')
       AND public.app_has_permission('module:cost-build-manager','edit'))
 );
$function$;
COMMIT;