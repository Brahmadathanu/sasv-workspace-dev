\set ON_ERROR_STOP on
\set QUIET on
CREATE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF NOT c THEN RAISE EXCEPTION 'FAIL: %', m; END IF; RAISE NOTICE 'PASS: %', m; END $$;
CREATE FUNCTION pg_temp.rpc(u text, items bigint[]) RETURNS jsonb LANGUAGE plpgsql AS $$ DECLARE r jsonb; BEGIN
  PERFORM set_config('request.jwt.claim.sub', u, false); SET LOCAL ROLE authenticated;
  r := public.inv_c2_stock_mos_preview('stock-purchase-explorer', items); RESET ROLE; RETURN r; END $$;
GRANT ALL ON FUNCTION pg_temp.rpc(text,bigint[]) TO PUBLIC;
\set owner '00000000-0000-0000-0000-000000000001'
\set other '00000000-0000-0000-0000-000000000002'
-- 1 first refresh and snapshot parity
SELECT pg_temp.ok(app_private.inv_c2_serving_refresh(true)->>'result' = 'REFRESHED', 'forced refresh publishes snapshot');
SELECT pg_temp.ok((SELECT count(*) FROM app_private.inv_c2_serving) = 50 AND NOT EXISTS (SELECT 1 FROM app_private.inv_c2_serving s JOIN public.v_inv_c2_stock_mos_shadow v USING (stock_item_id)
  WHERE (s.stock_status,s.stock_qty,s.mos_status,s.mos_months) IS DISTINCT FROM (v.stock_status,v.stock_qty,v.mos_status,v.mos_months)), 'snapshot equals live view for every row');
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->>'source' = 'SERVING', 'RPC reads the snapshot when current');
-- 2 non-forced refresh is a no-op while current
SELECT pg_temp.ok(app_private.inv_c2_serving_refresh(false)->>'result' = 'SKIPPED_CURRENT', 'refresh skipped when snapshot provably current');
-- 3 access control still holds
SELECT pg_temp.ok((SELECT count(*) FROM (SELECT pg_temp.rpc(:'owner', ARRAY[5]::bigint[])) q) = 1, 'owner permitted');
DO $$ BEGIN PERFORM pg_temp.rpc('00000000-0000-0000-0000-000000000002', ARRAY[5]::bigint[]); RAISE EXCEPTION 'FAIL: reviewer without preview permission was served'; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: reviewer without preview permission denied'; END $$;
DO $$ BEGIN SET LOCAL ROLE authenticated; PERFORM 1 FROM app_private.inv_c2_serving; RESET ROLE; RAISE EXCEPTION 'FAIL: authenticated read snapshot table'; EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RAISE NOTICE 'PASS: authenticated cannot read snapshot table'; END $$;
DO $$ BEGIN SET LOCAL ROLE authenticated; PERFORM app_private.inv_c2_serving_refresh(true); RESET ROLE; RAISE EXCEPTION 'FAIL: authenticated can refresh'; EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RAISE NOTICE 'PASS: authenticated cannot call refresh'; END $$;
-- 4 certification invalidation: insert, update, delete each invalidate; RPC falls back to live and shows the live value
INSERT INTO public.inv_c2_certified_closing VALUES ('FX', 45, date '2026-12-08', 777, 777, 0);
SELECT pg_temp.ok((SELECT status FROM app_private.inv_c2_serving_state) = 'INVALIDATED', 'certification insert invalidates snapshot');
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[45]::bigint[])->>'source' = 'LIVE' AND (pg_temp.rpc(:'owner', ARRAY[45]::bigint[])->'rows'->0->>'stock_qty')::numeric = 777, 'RPC serves live value (777) after invalidation');
SELECT pg_temp.ok(app_private.inv_c2_serving_refresh(false)->>'result' = 'REFRESHED', 'refresh recovers from invalidation');
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[45]::bigint[])->>'source' = 'SERVING', 'snapshot serves again after refresh');
UPDATE public.inv_c2_certified_closing SET closing_qty = 0 WHERE inv_stock_item_id = 45;
SELECT pg_temp.ok((SELECT status FROM app_private.inv_c2_serving_state) = 'INVALIDATED' AND pg_temp.rpc(:'owner', ARRAY[45]::bigint[])->'rows'->0->>'stock_status' = 'VERIFIED_ZERO_STOCK', 'certification update invalidates and live shows verified zero');
SELECT app_private.inv_c2_serving_refresh(false);
DELETE FROM public.inv_c2_certified_closing WHERE inv_stock_item_id = 45;
SELECT pg_temp.ok((SELECT status FROM app_private.inv_c2_serving_state) = 'INVALIDATED' AND pg_temp.rpc(:'owner', ARRAY[45]::bigint[])->'rows'->0->>'stock_status' = 'WITHHELD_NOT_CERTIFIED', 'certification delete invalidates and item is withheld, never stale certified');
SELECT app_private.inv_c2_serving_refresh(false);
-- 5 source fingerprint: new extract batch and rate change fall back without any trigger
INSERT INTO public.inv_movement_extract_batch VALUES ('FX', date '2026-12-11', 'COMPLETE', now(), 3);
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->>'fallback_reason' = 'SNAPSHOT_SOURCE_CHANGED', 'new extract batch changes fingerprint, RPC reads live');
SELECT app_private.inv_c2_serving_refresh(false);
UPDATE app_private.inv_consumption_rate_preview SET replenishment_avg_6m = 10 WHERE inv_stock_item_id = 5;
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->>'fallback_reason' = 'SNAPSHOT_SOURCE_CHANGED' AND (pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->'rows'->0->>'mos_months')::numeric = 5, 'rate change changes fingerprint and live MOS reflects it (50/10=5)');
SELECT app_private.inv_c2_serving_refresh(false);
-- 6 expiry
UPDATE app_private.inv_c2_serving_state SET materialised_at = now() - interval '7 hours';
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->>'fallback_reason' = 'SNAPSHOT_EXPIRED', 'snapshot older than max_age is not served');
SELECT pg_temp.ok(app_private.inv_c2_serving_refresh(false)->>'result' = 'REFRESHED', 'expired snapshot is refreshed');
-- 7 rollback switch
UPDATE app_private.inv_c2_serving_state SET serving_enabled = false;
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->>'fallback_reason' = 'SERVING_DISABLED', 'serving_enabled=false forces live path');
UPDATE app_private.inv_c2_serving_state SET serving_enabled = true;
-- 8 kill switch still wins
UPDATE app_private.inv_c2_preview_control SET enabled = false;
SELECT pg_temp.ok((pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->>'enabled')::boolean = false AND jsonb_array_length(pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->'rows') = 0, 'preview kill switch returns no rows');
UPDATE app_private.inv_c2_preview_control SET enabled = true;
-- 9 refresh failure cannot leave stale stock presented as certified
UPDATE public.inv_stock_item SET active = false;   -- shadow view now empty: refresh must refuse
UPDATE app_private.inv_c2_serving_state SET status='INVALIDATED';
CREATE TEMP TABLE _fr AS SELECT app_private.inv_c2_serving_refresh(true) r;
SELECT pg_temp.ok((SELECT r->>'result' FROM _fr) = 'FAILED', 'refresh of an empty source is refused');
SELECT pg_temp.ok((SELECT status FROM app_private.inv_c2_serving_state) = 'INVALIDATED' AND (SELECT last_error FROM app_private.inv_c2_serving_state) IS NOT NULL, 'failed refresh records the error and keeps snapshot INVALIDATED');
SELECT pg_temp.ok((SELECT count(*) FROM app_private.inv_c2_serving) = 50, 'failed refresh left previous rows untouched (not served, state is INVALIDATED)');
SELECT pg_temp.ok(pg_temp.rpc(:'owner', ARRAY[5]::bigint[])->>'source' = 'LIVE', 'RPC serves live (not the old snapshot) after a failed refresh');
UPDATE public.inv_stock_item SET active = true;
CREATE TEMP TABLE _rr AS SELECT app_private.inv_c2_serving_refresh(false) r;
SELECT pg_temp.ok((SELECT r->>'result' FROM _rr) = 'REFRESHED' AND (SELECT last_error FROM app_private.inv_c2_serving_state) IS NULL, 'next refresh recovers and clears the error');
