BEGIN;
SET LOCAL lock_timeout = '2s';
CREATE OR REPLACE FUNCTION app_private.ei_sales_territory(
 p_from date, p_to date, p_group text, p_period text, p_filters jsonb,
 p_sort text, p_limit integer, p_offset integer, p_export boolean, p_include_dimensions boolean, p_search text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF p_filters = '{}'::jsonb AND p_export IS NOT TRUE AND p_include_dimensions IS NOT NULL
    AND p_group IN ('all','status','product','sku','category','subcategory','group','subgroup','selling_region','selling_godown','month',
                    'region','assigned_godown','state','district','area','debtor_type')
    AND p_period IN ('mtd','ytd','rolling_12','custom')
    AND p_sort IN ('value_desc','value_asc','key') AND p_limit BETWEEN 1 AND 200 AND p_offset BETWEEN 0 AND 20000
    AND length(coalesce(p_search,''))<=120
    AND coalesce((SELECT ready FROM app_private.ei_sales_month_state),false)
 THEN
   BEGIN
     RETURN app_private.ei_sales_territory_fast(p_from,p_to,p_group,p_period,p_filters,p_sort,p_limit,p_offset,p_export,p_include_dimensions,p_search);
   EXCEPTION WHEN OTHERS THEN
     -- Validation, permission and timeout errors are the caller's answer; anything else falls back to the exact reader.
     IF SQLSTATE IN ('22023','42501','57014') THEN RAISE; END IF;
     RAISE WARNING 'Sales month-state reader failed (%); using the exact legacy reader',SQLERRM;
   END;
 END IF;
 RETURN app_private.ei_sales_territory_legacy(p_from,p_to,p_group,p_period,p_filters,p_sort,p_limit,p_offset,p_export,p_include_dimensions,p_search);
END $$;
DROP FUNCTION app_private.ei_sales_territory_products_corrected(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text);
COMMIT;
