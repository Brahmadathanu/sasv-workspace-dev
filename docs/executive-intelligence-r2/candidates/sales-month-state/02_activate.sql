-- Dispatch eligible Territory requests to the month-state reader and serve history months from the cells.
-- The exact legacy reader is kept (renamed) as the fallback for filtered, status-group, export and not-ready requests.
BEGIN;
SET LOCAL lock_timeout = '2s';
DO $$
BEGIN
  IF NOT coalesce((SELECT ready FROM app_private.ei_sales_month_state),false) THEN
    RAISE EXCEPTION 'Sales month state is not built';
  END IF;
END $$;

ALTER FUNCTION app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)
  RENAME TO ei_sales_territory_legacy;
REVOKE EXECUTE ON FUNCTION app_private.ei_sales_territory_legacy(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)
  FROM PUBLIC,anon,authenticated;

CREATE FUNCTION app_private.ei_sales_territory(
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
REVOKE ALL ON FUNCTION app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.ei_sales_territory(date,date,text,text,jsonb,text,integer,integer,boolean,boolean,text) TO authenticated;

-- History months: same contract, served from the cells (scope baked in) with the exact original as fallback.
ALTER FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer) RENAME TO ei_sales_verified_months_legacy;
REVOKE EXECUTE ON FUNCTION public.ei_sales_verified_months_legacy(date,date,integer,integer,bigint,integer) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.ei_sales_verified_months(p_from date, p_to date, p_region integer DEFAULT NULL::integer, p_godown integer DEFAULT NULL::integer, p_product bigint DEFAULT NULL::bigint, p_sku integer DEFAULT NULL::integer)
 RETURNS TABLE(month_start date, sku_id integer, product_id bigint, region_id integer, godown_id integer, qty_units numeric, qty_billed numeric, billed_amount numeric, source_max_inserted_at timestamp with time zone, amount_ambiguous boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' SET enable_nestloop TO 'off'
AS $function$
BEGIN
 PERFORM public.ei_sales_access();
 IF p_from IS NULL OR p_to IS NULL OR p_from<>date_trunc('month',p_from)::date OR p_to<>date_trunc('month',p_to)::date OR p_from>p_to OR p_to> (p_from+interval '12 months')::date THEN RAISE EXCEPTION 'Invalid month bounds' USING ERRCODE='22023'; END IF;
 IF p_from=p_to THEN RETURN; END IF;
 IF NOT coalesce((SELECT s.ready FROM app_private.ei_sales_month_state s),false) THEN
  RETURN QUERY SELECT * FROM public.ei_sales_verified_months_legacy(p_from,p_to,p_region,p_godown,p_product,p_sku);
  RETURN;
 END IF;
 RETURN QUERY
 WITH sk AS MATERIALIZED (
  SELECT l.id AS item_id,k.sku_id AS m_sku,k.product_id AS m_product
  FROM app_private.ei_sales_label l JOIN app_private.ei_sales_sku_keys k ON k.key=l.key AND k.matches=1 WHERE l.kind='I'
 ), gd AS MATERIALIZED (
  SELECT l.id AS depot_id,g.region_id AS m_region,g.godown_id AS m_godown
  FROM app_private.ei_sales_label l JOIN app_private.ei_sales_godown_keys g ON g.key=l.key AND g.matches=1 WHERE l.kind='D'
 )
 SELECT c.month,sk.m_sku::integer,sk.m_product,gd.m_region,gd.m_godown,
  CASE WHEN sum(c.p_cac)=sum(c.p_rows) THEN sum(c.p_sac) END,
  CASE WHEN sum(c.p_cb)=sum(c.p_rows) THEN sum(c.p_sb) END,
  sum(c.p_ss),max(c.p_ins),(sum(c.p_rows)-sum(c.p_cs))>0
 FROM app_private.ei_sales_month_cell c JOIN sk ON sk.item_id=c.item_id JOIN gd ON gd.depot_id=c.depot_id
 WHERE c.month>=p_from AND c.month<p_to
  AND (p_region IS NULL OR gd.m_region=p_region) AND (p_godown IS NULL OR gd.m_godown=p_godown)
  AND (p_product IS NULL OR sk.m_product=p_product) AND (p_sku IS NULL OR sk.m_sku=p_sku)
 GROUP BY c.month,sk.m_sku,sk.m_product,gd.m_region,gd.m_godown;
END $function$;
REVOKE ALL ON FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_sales_verified_months(date,date,integer,integer,bigint,integer) TO authenticated,service_role;
COMMIT;
