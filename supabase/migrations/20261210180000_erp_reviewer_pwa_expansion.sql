-- Narrow PWA external reviewer expansion: products, plant occupancy, curated architecture reference.
-- No formulation lines, financial valuations, supplier/customer records, or lab result observations.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_external_reviewer_read_allowed(p_target text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $fn$
 SELECT EXISTS (
   SELECT 1 FROM public.external_reviewer_access_subject e
   JOIN public.user_permissions_canonical p ON p.user_id=e.user_id
   WHERE e.user_id=auth.uid() AND e.status='review_approved'
     AND p.target=p_target AND p.can_view AND NOT p.can_edit
     AND p_target IN (
       'module:manage-categories','module:manage-subcategories',
       'module:manage-product-groups','module:manage-subgroups',
       'module:manage-products','module:plant-occupancy',
       'module:erp-reviewer-overview')
 );
$fn$;
REVOKE ALL ON FUNCTION public.app_external_reviewer_read_allowed(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.app_external_reviewer_read_allowed(text) TO authenticated;

DO $do$
DECLARE rec record;
BEGIN
  FOR rec IN SELECT * FROM (VALUES
    ('products','module:manage-products'),
    ('product_skus','module:manage-products'),
    ('season_profile','module:manage-products'),
    ('plant_machinery','module:plant-occupancy'),
    ('areas','module:plant-occupancy')
  ) AS t(tbl,target)
  LOOP
    EXECUTE format(
      'ALTER POLICY external_reviewer_quarantine ON public.%I USING (NOT (SELECT public.app_is_external_reviewer()) OR (SELECT public.app_external_reviewer_read_allowed(%L))) WITH CHECK (NOT (SELECT public.app_is_external_reviewer()))',
      rec.tbl,rec.target);
  END LOOP;
END $do$;

UPDATE public.app_modules SET min_nav_mode='read',updated_at=now()
 WHERE module_key IN ('manage-products','plant-occupancy');

INSERT INTO public.permission_targets(key,kind,label,sort_order,is_assignable,meta)
VALUES ('module:erp-reviewer-overview','module','ERP Requirements Reference',450,true,
        '{"scope":"pwa_external_reference","read_only":true}'::jsonb)
ON CONFLICT (key) DO UPDATE SET label=EXCLUDED.label,is_assignable=true;

INSERT INTO public.app_modules
(module_key,target_key,label,description,section_key,sort_order,icon_key,is_active,is_assignable,show_in_navigation,min_nav_mode)
VALUES ('erp-reviewer-overview','module:erp-reviewer-overview','ERP Requirements Reference',
 'Restricted read-only reference to SASV product, production, material, route, BMR, BOM and QC architectures.',
 'product-reference-master',34,'book-open',true,true,true,'read')
ON CONFLICT(module_key) DO UPDATE SET
 label=EXCLUDED.label,description=EXCLUDED.description,
 section_key=EXCLUDED.section_key,sort_order=EXCLUDED.sort_order,
 min_nav_mode='read',is_active=true,is_assignable=true,show_in_navigation=true,updated_at=now();

INSERT INTO public.app_module_clients(module_key,client_key,route_path,nav_enabled,launch_mode)
VALUES ('erp-reviewer-overview','pwa','public/shared/erp-reviewer-overview.html',true,'direct')
ON CONFLICT(module_key,client_key) DO UPDATE SET
 route_path=EXCLUDED.route_path,nav_enabled=true,launch_mode='direct',updated_at=now();

CREATE OR REPLACE FUNCTION public.erp_external_reviewer_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,costing,lab
AS $fn$
BEGIN
 IF NOT public.app_external_reviewer_read_allowed('module:erp-reviewer-overview') THEN
    RAISE EXCEPTION 'External ERP reviewer reference access denied' USING ERRCODE='42501';
 END IF;

 RETURN jsonb_build_object(
  'product_master',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT id,item AS product_name,coalesce(uom_base,'') AS base_uom,
                 coalesce(status,'') AS status,is_seasonal,is_llt
          FROM public.products ORDER BY item LIMIT 150) x),
  'material_categories',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT code,label FROM public.inv_class_category ORDER BY sort_order,label LIMIT 100)x),
  'material_subcategories',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT code,label,category_id FROM public.inv_class_subcategory ORDER BY sort_order,label LIMIT 150)x),
  'material_groups',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT code,label,subcategory_id FROM public.inv_class_group ORDER BY sort_order,label LIMIT 150)x),
  'material_subgroups',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT code,label,group_id FROM public.inv_class_subgroup ORDER BY sort_order,label LIMIT 150)x),
  'production_sections',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT id,section_name FROM public.sections ORDER BY section_name LIMIT 100)x),
  'production_subsections',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT id,section_id,subsection_name FROM public.subsections ORDER BY subsection_name LIMIT 120)x),
  'production_areas',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT id,section_id,subsection_id,area_name FROM public.areas ORDER BY area_name LIMIT 120)x),
  'equipment',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT id,plant_name,area_id,status FROM public.plant_machinery ORDER BY plant_name LIMIT 150)x),
  'route_families',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT id,family_code,family_name,status FROM costing.production_route_family ORDER BY family_name LIMIT 120)x),
  'family_routes',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT id,route_family_id,route_name,route_version,status FROM costing.production_route_family_route ORDER BY route_name LIMIT 150)x),
  'route_steps',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT family_route_id,sequence_no,step_key,behaviour_code,is_mandatory,
                 allows_repeat,allows_skip_with_approval
          FROM costing.production_route_family_route_step ORDER BY family_route_id,sequence_no LIMIT 180)x),
  'route_override_types',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT coalesce(operation_type,'(unset)') AS operation_type,count(*) AS entries
          FROM costing.product_process_route_override GROUP BY operation_type ORDER BY operation_type)x),
  'bmr_lifecycle',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT coalesce(lifecycle_status,'(unclassified)') AS lifecycle_status,count(*) AS batches
          FROM public.bmr_details GROUP BY lifecycle_status ORDER BY lifecycle_status)x),
  'bom_governance',jsonb_build_array(
    jsonb_build_object('area','RM BOM headers','records',(SELECT count(*) FROM public.rm_bom_header)),
    jsonb_build_object('area','SP BOM headers','records',(SELECT count(*) FROM public.sp_bom_header)),
    jsonb_build_object('area','Approved/frozen PM BOM revisions','records',(SELECT count(*) FROM public.plm_bom_revision
       WHERE status IN ('approved','frozen','active'))),
    jsonb_build_object('area','PM BOM revision records','records',(SELECT count(*) FROM public.plm_bom_revision))
  ),
  'quality_protocols',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT category_code,category_name,subject_type,is_active
          FROM lab.protocol_category ORDER BY category_name LIMIT 120)x),
  'quality_specifications',(
    SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
    FROM (SELECT spec_name,subject_type,version_no,is_active,effective_from,effective_to
          FROM lab.spec_profile ORDER BY spec_name,version_no DESC LIMIT 120)x),
  'disclosure_note','Representative live reference metadata only; no formulation lines, production costs, vendor pricing, analysis results or individual BMR records.'
 );
END;
$fn$;
REVOKE ALL ON FUNCTION public.erp_external_reviewer_overview() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_external_reviewer_overview() TO authenticated;
COMMIT;