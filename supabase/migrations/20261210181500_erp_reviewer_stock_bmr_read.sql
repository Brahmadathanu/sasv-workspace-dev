-- PWA-only controlled read access to non-confidential FG stock and BMR card viewers.
-- All existing public DML denies and confidential-formulation restrictions remain intact.
BEGIN;
CREATE OR REPLACE FUNCTION public.app_external_reviewer_read_allowed(p_target text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM public.external_reviewer_access_subject e
   JOIN public.user_permissions_canonical p ON p.user_id=e.user_id
   WHERE e.user_id=auth.uid() AND e.status='review_approved'
     AND p.target=p_target AND p.can_view AND NOT p.can_edit
     AND p_target IN ('module:manage-categories','module:manage-subcategories',
       'module:manage-product-groups','module:manage-subgroups',
       'module:manage-products','module:plant-occupancy',
       'module:erp-reviewer-overview','module:fg-bulk-stock',
       'module:bottled-stock','module:bmr-card-not-initiated')
 );
$fn$;
REVOKE ALL ON FUNCTION public.app_external_reviewer_read_allowed(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.app_external_reviewer_read_allowed(text) TO authenticated;

-- Eliminate the previously observed unrestricted authenticated BMR-card view path.
-- Staff are unchanged; reviewer identities need the exact View-only module grant.
CREATE OR REPLACE VIEW public.bmr_card_not_initiated AS
 SELECT bd.id AS bmr_id,bd.item,bd.product_id,bd.bn,bd.batch_size,bd.uom,bd.created_at,
        c.category_name AS category,sc.subcategory_name AS subcategory,
        pg.group_name AS product_group,sg.sub_group_name AS subgroup
 FROM public.bmr_details bd
 LEFT JOIN public.daily_work_log dw ON dw.item=bd.item AND dw.batch_number=bd.bn
 JOIN public.products p ON p.item=bd.item
 JOIN public.sub_groups sg ON sg.id=p.sub_group_id
 JOIN public.product_groups pg ON pg.id=sg.product_group_id
 JOIN public.sub_categories sc ON sc.id=pg.sub_category_id
 JOIN public.categories c ON c.id=sc.category_id
 WHERE dw.id IS NULL AND bd.lifecycle_status='ACTIVE'
   AND (NOT public.app_is_external_reviewer()
        OR public.app_external_reviewer_read_allowed('module:bmr-card-not-initiated'));

CREATE OR REPLACE FUNCTION public.erp_external_stock_snapshot(p_kind text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $fn$
BEGIN
 IF p_kind='FG_BULK' THEN
   IF NOT public.app_external_reviewer_read_allowed('module:fg-bulk-stock')
     THEN RAISE EXCEPTION 'FG Bulk reviewer read denied' USING ERRCODE='42501'; END IF;
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT item,bn,qty_on_hand,on_hand_qty_uom,category_name,
              subcategory,product_group,subgroup,last_updated,product_id
         FROM public.fg_bulk_stock WHERE qty_on_hand<>0 ORDER BY item,bn LIMIT 2500)x);
 ELSIF p_kind='BOTTLED' THEN
   IF NOT public.app_external_reviewer_read_allowed('module:bottled-stock')
     THEN RAISE EXCEPTION 'Bottled Stock reviewer read denied' USING ERRCODE='42501'; END IF;
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT batch_number,pack_size,uom,on_hand,item,category,sub_category,
              "group",sub_group FROM public.bottled_stock_on_hand ORDER BY item,batch_number LIMIT 2500)x);
 ELSIF p_kind='BMR_CARD' THEN
   IF NOT public.app_external_reviewer_read_allowed('module:bmr-card-not-initiated')
     THEN RAISE EXCEPTION 'BMR Card reviewer read denied' USING ERRCODE='42501'; END IF;
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM
      (SELECT bmr_id,item,bn,batch_size,uom,category,subcategory,product_group,subgroup
       FROM public.bmr_card_not_initiated ORDER BY item,bn LIMIT 1500)x);
 END IF;
 RAISE EXCEPTION 'Unknown external reviewer stock view' USING ERRCODE='22023';
END;
$fn$;
REVOKE ALL ON FUNCTION public.erp_external_stock_snapshot(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_external_stock_snapshot(text) TO authenticated;
UPDATE public.app_modules SET min_nav_mode='read',updated_at=now()
 WHERE module_key IN ('fg-bulk-stock','bottled-stock','bmr-card-not-initiated');
COMMIT;