-- Schema portion of the owner-executed SQL Editor installation, reconciled from original script and live catalog.
-- Historical operational source_group column is removed by the subsequent 20261212144215 migration.
-- Source-specific backfill is separate, not seeded into every environment.
CREATE TABLE IF NOT EXISTS app_private.inv_tally_master_alias_import_row (
 source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
 source_row integer NOT NULL CHECK (source_row > 0),
 source_group text NOT NULL CHECK (btrim(source_group) <> ''),
 source_display_name text NOT NULL CHECK (btrim(source_display_name) <> ''),
 disposition text NOT NULL CHECK (disposition IN ('NO_KNOWN_NAME','AMBIGUOUS_OR_UNMAPPED','EXACT_NAME_NO_ALIAS_INFERRED','MATCHED_ALIAS_OR_PART_NO','REVIEW_SUFFIX')),
 inv_stock_item_id bigint REFERENCES public.inv_stock_item(id) ON DELETE RESTRICT,
 tally_item_name text,
 candidate_alias text,
 imported_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (source_sha256,source_row)
);
ALTER TABLE app_private.inv_tally_master_alias_import_row ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.inv_tally_master_alias_import_row FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS public.inv_stock_item_tally_master_alias (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 inv_stock_item_id bigint NOT NULL REFERENCES public.inv_stock_item(id) ON DELETE RESTRICT,
 tally_company text NOT NULL CHECK (btrim(tally_company) <> ''),
 tally_item_name text NOT NULL CHECK (btrim(tally_item_name) <> ''),
 alias_text text NOT NULL CHECK (btrim(alias_text) <> ''),
 alias_key text GENERATED ALWAYS AS (lower(btrim(alias_text))) STORED NOT NULL,
 source_group text,
 source_display_name text NOT NULL CHECK (btrim(source_display_name) <> ''),
 source_type text NOT NULL DEFAULT 'ALIAS_OR_PART_NO' CHECK (source_type IN ('ALIAS','PART_NO','ALIAS_OR_PART_NO')),
 source_as_of_date date,
 source_file text NOT NULL DEFAULT 'stock-item-chart-of-accounts.xlsx' CHECK (btrim(source_file) <> ''),
 source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
 source_row integer NOT NULL CHECK (source_row > 0),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (source_sha256,source_row),
 FOREIGN KEY (source_sha256,source_row) REFERENCES app_private.inv_tally_master_alias_import_row(source_sha256,source_row) ON DELETE RESTRICT
);
ALTER TABLE public.inv_stock_item_tally_master_alias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inv_stock_item_tally_master_alias FROM PUBLIC,anon,authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS inv_tally_master_alias_active_identity_uq ON public.inv_stock_item_tally_master_alias(tally_company,inv_stock_item_id,lower(btrim(tally_item_name)),alias_key) WHERE active;
CREATE INDEX IF NOT EXISTS inv_tally_master_alias_item_idx ON public.inv_stock_item_tally_master_alias(inv_stock_item_id) WHERE active;
CREATE OR REPLACE FUNCTION app_private.inv_tally_master_alias_require_access(p_module text)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
BEGIN
 IF auth.uid() IS NULL OR p_module IS NULL OR p_module NOT IN ('stock-purchase-explorer','procurement-execution-console','mrp-material-board','executive-mis-dashboard') THEN RAISE EXCEPTION 'Alias access denied' USING ERRCODE='42501'; END IF;
 PERFORM public.require_permission('module:'||p_module,false);
 IF p_module='executive-mis-dashboard' AND NOT coalesce(app_private.ei_read_lens('materials'),false) THEN RAISE EXCEPTION 'Materials access denied' USING ERRCODE='42501'; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.inv_tally_master_alias_lookup(p_module text, p_item_ids bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
DECLARE v_result jsonb;
BEGIN
 PERFORM app_private.inv_tally_master_alias_require_access(p_module);
 IF p_item_ids IS NULL OR cardinality(p_item_ids)>500 THEN RAISE EXCEPTION 'Specify at most 500 item IDs' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.stock_item_id,x.alias_text,x.tally_item_name),'[]'::jsonb) INTO v_result FROM (SELECT DISTINCT a.inv_stock_item_id AS stock_item_id,a.alias_text,a.source_type,a.tally_item_name FROM public.inv_stock_item_tally_master_alias a WHERE a.active AND a.inv_stock_item_id=ANY(p_item_ids)) x;
 RETURN v_result;
END $function$;

CREATE OR REPLACE FUNCTION public.inv_search_stock_items(p_module text, p_search text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
AS $function$
DECLARE v_result jsonb; q text:=lower(btrim(coalesce(p_search,'')));
BEGIN
 PERFORM app_private.inv_tally_master_alias_require_access(p_module);
 IF length(q)>256 THEN RAISE EXCEPTION 'Search exceeds 256 characters' USING ERRCODE='22023'; END IF;
 IF q='' THEN RETURN jsonb_build_object('stock_item_ids','[]'::jsonb,'search_applied',false); END IF;
 SELECT coalesce(jsonb_agg(i.id ORDER BY i.id),'[]'::jsonb) INTO v_result FROM public.inv_stock_item i WHERE
 strpos(lower(i.name),q)>0 OR strpos(lower(coalesce(i.code,'')),q)>0 OR EXISTS (SELECT 1 FROM public.inv_stock_item_tally_master_alias a WHERE a.inv_stock_item_id=i.id AND a.active AND strpos(a.alias_key,q)>0) OR EXISTS (SELECT 1 FROM public.inv_stock_item_alias a WHERE a.inv_stock_item_id=i.id AND a.status='mapped' AND strpos(lower(a.tally_item_name),q)>0);
 RETURN jsonb_build_object('stock_item_ids',v_result,'search_applied',true);
END $function$;
REVOKE ALL ON FUNCTION app_private.inv_tally_master_alias_require_access(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.inv_tally_master_alias_lookup(text,bigint[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.inv_tally_master_alias_lookup(text,bigint[]) TO authenticated;
REVOKE ALL ON FUNCTION public.inv_search_stock_items(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.inv_search_stock_items(text,text) TO authenticated;
