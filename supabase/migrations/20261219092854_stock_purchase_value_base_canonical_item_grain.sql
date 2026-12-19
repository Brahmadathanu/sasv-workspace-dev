-- WP-05 (DB stability programme, 2026-12-19): restore cron job 48 and the Stock & Purchase serving MV.
--
-- Root cause (evidence in docs/db-stability-2026-12/DB_PERFORMANCE_STABILITY_AUDIT_AND_PLAN.md, section 5):
--   app_private.mv_stock_purchase_value_base is unique on (section_key, inv_stock_item_id) but its
--   'rm_receiving' branch was emitted at Tally-line grain (one row per Tally stock-item name in the RMS godown).
--   Two valid aliases of stock item 1122 ("Gulgulu: Grade 1 - Sudhi (Gulika)" alias 173 and "(Production)" alias 813)
--   are both reported by Tally, so REFRESH ... CONCURRENTLY inserts two rows with the same key and fails.
--   Job 48 has failed on this error since 2026-05-21 (last success), leaving the MV ~7 months stale.
--
-- Fix: aggregate the receiving branch to the canonical stock item (SUM of the per-line stock_value, which is already
-- round(qty*rate,2) per line). No DISTINCT, no row deletion, no relaxed constraint: the uniqueness contract is kept and
-- the grain now matches it. All other branches are unchanged.
--
-- Swap strategy: build the replacement beside the live MV, then drop/rename inside this single transaction so readers
-- never observe a missing relation. Public security_invoker view and ACLs are recreated.
-- ACL note: live ACL on both objects was drifted to arwdDxtm for authenticated/service_role (incl. PG17 MAINTAIN, i.e. the
-- ability to REFRESH); the SA5 migration (20260810094702) documents SELECT-only. The recreated objects follow SA5.
-- Rollback: supabase/rollback-evidence/db-stability-20261219/rollback_wp05_stock_purchase_value_base.sql (instant rename; previous MV is retained as *_pre_20261219)

DO $guard$ BEGIN
 IF (SELECT count(*) FROM cron.job WHERE jobid=48 AND active
      AND command='refresh materialized view concurrently app_private.mv_stock_purchase_value_base;')<>1 THEN
   RAISE EXCEPTION 'Preimage drift: cron job 48 changed';
 END IF;
 IF to_regclass('app_private.mv_stock_purchase_value_base') IS NULL
    OR to_regclass('public.mv_stock_purchase_value_base') IS NULL
    OR to_regclass('app_private.mv_stock_purchase_value_base_next') IS NOT NULL
    OR to_regclass('app_private.mv_stock_purchase_value_base_pre_20261219') IS NOT NULL THEN
   RAISE EXCEPTION 'Preimage drift: stock purchase value base relations';
 END IF;
 IF (SELECT count(*) FROM pg_indexes WHERE schemaname='app_private' AND tablename='mv_stock_purchase_value_base')<>4 THEN
   RAISE EXCEPTION 'Preimage drift: index set changed';
 END IF;
END $guard$;

CREATE MATERIALIZED VIEW app_private.mv_stock_purchase_value_base_next AS
 SELECT
        CASE
            WHEN s.source_kind = 'rm'::text THEN 'rm_ready_to_use'::text
            WHEN s.source_kind = 'plm'::text THEN 'plm'::text
            WHEN s.source_kind = 'consumable'::text THEN 'consumable'::text
            WHEN s.source_kind = 'fuel'::text THEN 'fuel'::text
            ELSE s.source_kind
        END AS section_key,
        CASE
            WHEN s.source_kind = 'rm'::text THEN 'Raw Material – Ready to Use'::text
            WHEN s.source_kind = 'plm'::text THEN 'Packing Material'::text
            WHEN s.source_kind = 'consumable'::text THEN 'Consumables'::text
            WHEN s.source_kind = 'fuel'::text THEN 'Fuel'::text
            ELSE s.source_kind
        END AS section_label,
    s.source_kind,
        CASE
            WHEN s.source_kind = 'rm'::text THEN 'ready_to_use'::text
            ELSE 'current_stock'::text
        END AS stock_stage,
    s.inv_stock_item_id,
    s.code,
    s.name,
    s.category_code,
    s.subcategory_code,
    s.group_code,
    s.subgroup_code,
    round(COALESCE(s.qty_value, 0::numeric) * COALESCE(s.avg_rate_value, 0::numeric), 2) AS stock_value
   FROM public.v_stock_current_by_item s
UNION ALL
 SELECT 'rm_receiving'::text AS section_key,
    'Raw Material – Receiving Stock'::text AS section_label,
    'rm'::text AS source_kind,
    'receiving'::text AS stock_stage,
    r.inv_stock_item_id,
    r.code,
    r.name,
    r.category_code,
    r.subcategory_code,
    r.group_code,
    r.subgroup_code,
    round(sum(COALESCE(r.stock_value, 0::numeric)), 2) AS stock_value
   FROM public.v_rm_rms_stock_current r
  WHERE r.mapping_status = 'mapped'::text
  GROUP BY r.inv_stock_item_id, r.code, r.name, r.category_code, r.subcategory_code, r.group_code, r.subgroup_code
WITH DATA;

-- Fail the whole migration (atomic) if the new grain is not unique or does not reconcile to the authoritative source.
DO $verify$ DECLARE n bigint; d bigint; mv_tot numeric; src_tot numeric; BEGIN
 SELECT count(*), count(DISTINCT (section_key,inv_stock_item_id)) INTO n, d FROM app_private.mv_stock_purchase_value_base_next;
 IF n<>d THEN RAISE EXCEPTION 'New MV is not unique at (section_key, inv_stock_item_id): % rows, % keys', n, d; END IF;
 SELECT round(coalesce(sum(stock_value),0),2) INTO mv_tot FROM app_private.mv_stock_purchase_value_base_next WHERE section_key='rm_receiving';
 SELECT round(coalesce(sum(coalesce(stock_value,0)),0),2) INTO src_tot FROM public.v_rm_rms_stock_current WHERE mapping_status='mapped';
 IF mv_tot IS DISTINCT FROM src_tot THEN RAISE EXCEPTION 'rm_receiving total % does not reconcile to source %', mv_tot, src_tot; END IF;
END $verify$;

CREATE UNIQUE INDEX uq_mv_stock_purchase_value_base_section_item_next ON app_private.mv_stock_purchase_value_base_next USING btree (section_key, inv_stock_item_id);
CREATE INDEX idx_mv_stock_purchase_value_base_source_next ON app_private.mv_stock_purchase_value_base_next USING btree (source_kind);
CREATE INDEX idx_mv_stock_purchase_value_base_class_next ON app_private.mv_stock_purchase_value_base_next USING btree (category_code, subcategory_code, group_code, subgroup_code);
CREATE INDEX idx_mv_stock_purchase_value_base_search_next ON app_private.mv_stock_purchase_value_base_next USING gin ((((COALESCE(name, ''::text) || ' '::text) || COALESCE(code, ''::text))) gin_trgm_ops);

DROP VIEW public.mv_stock_purchase_value_base;
-- Keep the previous MV (stale snapshot, identical definition) as an instant rollback target; cleaned up after the 72 h observation period.
ALTER MATERIALIZED VIEW app_private.mv_stock_purchase_value_base RENAME TO mv_stock_purchase_value_base_pre_20261219;
ALTER INDEX app_private.uq_mv_stock_purchase_value_base_section_item RENAME TO uq_mv_stock_purchase_value_base_section_item_pre_20261219;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_source RENAME TO idx_mv_stock_purchase_value_base_source_pre_20261219;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_class RENAME TO idx_mv_stock_purchase_value_base_class_pre_20261219;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_search RENAME TO idx_mv_stock_purchase_value_base_search_pre_20261219;
REVOKE ALL ON TABLE app_private.mv_stock_purchase_value_base_pre_20261219 FROM PUBLIC, anon, authenticated, service_role;
ALTER MATERIALIZED VIEW app_private.mv_stock_purchase_value_base_next RENAME TO mv_stock_purchase_value_base;
ALTER INDEX app_private.uq_mv_stock_purchase_value_base_section_item_next RENAME TO uq_mv_stock_purchase_value_base_section_item;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_source_next RENAME TO idx_mv_stock_purchase_value_base_source;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_class_next RENAME TO idx_mv_stock_purchase_value_base_class;
ALTER INDEX app_private.idx_mv_stock_purchase_value_base_search_next RENAME TO idx_mv_stock_purchase_value_base_search;

ALTER MATERIALIZED VIEW app_private.mv_stock_purchase_value_base OWNER TO postgres;
REVOKE ALL ON TABLE app_private.mv_stock_purchase_value_base FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE app_private.mv_stock_purchase_value_base TO authenticated, service_role;

CREATE VIEW public.mv_stock_purchase_value_base
WITH (security_invoker = true)
AS SELECT section_key, section_label, source_kind, stock_stage, inv_stock_item_id, code, name,
          category_code, subcategory_code, group_code, subgroup_code, stock_value
   FROM app_private.mv_stock_purchase_value_base;
ALTER VIEW public.mv_stock_purchase_value_base OWNER TO postgres;
REVOKE ALL ON TABLE public.mv_stock_purchase_value_base FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.mv_stock_purchase_value_base TO authenticated, service_role;
