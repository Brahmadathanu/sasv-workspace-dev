-- Permit four approved product-classification viewers to external reviewers.
-- Other public tables and all public DML stay blocked by the existing quarantine/trigger.
BEGIN;
CREATE OR REPLACE FUNCTION public.app_external_reviewer_read_allowed(p_target text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS(
    SELECT 1 FROM public.external_reviewer_access_subject er
    JOIN public.user_permissions_canonical up ON up.user_id=er.user_id
    WHERE er.user_id=auth.uid() AND er.status='review_approved'
      AND up.target=p_target AND up.can_view=true AND up.can_edit=false
      AND p_target IN (
        'module:manage-categories','module:manage-subcategories',
        'module:manage-product-groups','module:manage-subgroups'
      )
  );
$function$;
REVOKE ALL ON FUNCTION public.app_external_reviewer_read_allowed(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.app_external_reviewer_read_allowed(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.app_external_reviewer_access_state()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog,public
AS $function$
 SELECT COALESCE(
   (SELECT CASE WHEN er.status='review_approved'
               AND EXISTS (SELECT 1 FROM public.user_permissions_canonical up
                 WHERE up.user_id=er.user_id AND up.can_view AND NOT up.can_edit
                   AND up.target IN ('module:manage-categories','module:manage-subcategories',
                         'module:manage-product-groups','module:manage-subgroups'))
           THEN 'review_approved' ELSE 'blocked' END
     FROM public.external_reviewer_access_subject er
    WHERE er.user_id=auth.uid()),
   'staff');
$function$;
REVOKE ALL ON FUNCTION public.app_external_reviewer_access_state() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.app_external_reviewer_access_state() TO authenticated;

DO $block$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
   ('categories','module:manage-categories'),
   ('sub_categories','module:manage-subcategories'),
   ('product_groups','module:manage-product-groups'),
   ('sub_groups','module:manage-subgroups'),
   ('product_group_kinds','module:manage-product-groups')
 ) AS x(tab,target_key)
 LOOP
   EXECUTE format(
     'ALTER POLICY external_reviewer_quarantine ON public.%I USING (NOT (SELECT public.app_is_external_reviewer()) OR (SELECT public.app_external_reviewer_read_allowed(%L))) WITH CHECK (NOT (SELECT public.app_is_external_reviewer()))',
     r.tab,r.target_key);
 END LOOP;
END $block$;

ALTER POLICY external_reviewer_quarantine ON public.app_nav_sections
 USING (
  NOT (SELECT public.app_is_external_reviewer())
  OR (SELECT public.app_external_reviewer_read_allowed('module:manage-categories'))
  OR (SELECT public.app_external_reviewer_read_allowed('module:manage-subcategories'))
  OR (SELECT public.app_external_reviewer_read_allowed('module:manage-product-groups'))
  OR (SELECT public.app_external_reviewer_read_allowed('module:manage-subgroups'))
 )
 WITH CHECK (NOT (SELECT public.app_is_external_reviewer()));
COMMIT;
