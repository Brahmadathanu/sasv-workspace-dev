-- EI final closure (#641) -- GOVERNED SEED CANDIDATE. NOT applied by CI, NOT part of any migration, NOT to be run before
-- independent verification and explicit owner authorisation.  Dry-run by default (ROLLBACK unless :commit = 1).
--
--   psql -X -v ON_ERROR_STOP=1 -v actor=<uuid of an authorised editor> -v approval_ref='<owner approval id>' \
--        -v sg_map='{"Honey":<sub_group_id>, ...one entry per product...}' -v stock_date=2026-12-22 -v commit=0 -f ei-final-closure-641-seed.sql
--
-- sg_map is mandatory and has NO default: the owner assigns each traded product its commercial sub-group (existing taxonomy only, nothing is created).
-- Run as the database owner role (postgres): the bounded sales-state publication touches app_private. The actor must already hold EDIT permission on
-- module:manage-products and module:tally-inv-mapping in user_permissions_canonical; the governed writers authorise that actor for real (no bypass).
--
-- The actor must hold module:manage-products (edit) and module:tally-inv-mapping (edit); every write goes through the existing governed
-- writers (rpc_create_product, rpc_create_product_sku, upsert_sku_alias) so audit, normalised-conflict refusal and permission checks apply.
-- No product_id/sku_id is guessed: identities are found by normalised name / (product, pack, UOM) or created. Existing matches are reused only
-- when proven (traded flag + identical pack/UOM/sample); anything contradictory aborts the whole transaction.
-- SKUs are created INACTIVE: activation needs approved MRP and selling-price/GST policies (never invented here). Aliases, products and the
-- stock snapshot publication happen atomically, so the Stock Checker unmapped diagnostic cannot clear before mapped stock exists.
\set ON_ERROR_STOP on
\if :{?actor}
\else
  \echo 'actor is required'
  \quit
\endif
\if :{?approval_ref}
\else
  \echo 'approval_ref is required'
  \quit
\endif
\if :{?sg_map}
\else
  \echo 'sg_map is required (JSON object: product item -> existing sub_group id)'
  \quit
\endif
\if :{?stock_date}
\else
  \echo 'stock_date is required'
  \quit
\endif
\if :{?commit}
\else
  \set commit 0
\endif
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10min';
SELECT set_config('seed.actor', :'actor', true), set_config('seed.ref', :'approval_ref', true), set_config('seed.sgmap', :'sg_map', true), set_config('seed.date', :'stock_date', true);
SELECT set_config('request.jwt.claim.sub', :'actor', true);   -- governed writers read auth.uid(); no request.jwt.claims is set (admin context)

-- Bounded publication: ~24 statement-level triggers (sku_aliases / product_skus) would each run a FULL refresh of every sales month. The canonical
-- month-state flag is switched off for THIS transaction only (readers outside it keep seeing the committed state), and the full refresh is run once
-- before the same transaction commits (see 'PUBLISH' below). Nothing is disabled outside the transaction; abort/dry-run restores it automatically.
DO $gate$
BEGIN
 IF to_regclass('app_private.ei_sales_month_state') IS NOT NULL THEN
  IF NOT (SELECT ready FROM app_private.ei_sales_month_state FOR UPDATE) THEN
   RAISE EXCEPTION 'SEED_PRECONDITION: sales month state is not ready (a backfill is running); retry later';
  END IF;
  UPDATE app_private.ei_sales_month_state SET ready = false;
 END IF;
END $gate$;

-- the approved manifest: 8 traded product identities, 10 SKUs, 14 raw aliases (exact raw text; '?' is the stored form of the rupee sign in Tally names)
CREATE TEMP TABLE seed_manifest(ord int, product_item text, pack numeric, uom text, is_sample boolean, raw_alias text) ON COMMIT DROP;
INSERT INTO seed_manifest VALUES
 (1,'Charma Mahima',75,'g',false,'CHARMA MAHIMA 75 GM'),
 (2,'Charma Mahima',75,'g',false,'CHARMA MAHIMA 75 GM MRP ?68/-'),
 (3,'Charma Mahima',75,'g',false,'CHARMA MAHIMA 75 GM - ?35/-'),
 (4,'Charma Mahima',15,'g',true ,'CHARMA MAHIMA 15 GM(Sample)'),
 (5,'Charma Sudhi',75,'g',false,'CHARMA SUDHI 75 GM'),
 (6,'Charma Sudhi',75,'g',false,'CHARMA SUDHI 75 GM MRP ?68/-'),
 (7,'Charma Sudhi',75,'g',false,'CHARMA SUDHI 75 GM - ?35/-'),
 (8,'Charma Sudhi',15,'g',true ,'CHARMA SUDHI 15 GM(Sample)'),
 (9,'Kripa Virgin Coconut Oil',100,'mL',false,'KRIPA VIRGIN COCONUT OIL 100 ML'),
 (10,'Nallamangalam Blue',150,'g',false,'NALLAMANGALAM-BLUE 150 GM'),
 (11,E'Agarbathi \u2013 Jasmin',27,'g',false,'AGARBATHI - JASMIN 27 GM'),
 (12,E'Agarbathi \u2013 Raat Rani',27,'g',false,'AGARBATHI - RAAT RANI 27 GM'),
 (13,E'Agarbathi \u2013 Sandal',27,'g',false,'AGARBATHI - SANDAL 27 GM'),
 (14,'Honey',250,'g',false,'HONEY 250 GM');

-- BEFORE reconciliation (read-only evidence)
CREATE TEMP TABLE seed_before ON COMMIT DROP AS
 SELECT 'stock_unmapped_rows' k, count(*)::numeric v FROM public.v_unmapped_stock_today
 UNION ALL SELECT 'stock_unmapped_value', coalesce(sum(stock_value),0) FROM public.v_unmapped_stock_today
 UNION ALL SELECT 'stock_unmapped_target_value', coalesce(sum(u.stock_value),0) FROM public.v_unmapped_stock_today u JOIN seed_manifest m ON public.normalize_key(m.raw_alias)=public.normalize_key(u.tally_item_name)
 UNION ALL SELECT 'stock_raw_value', coalesce(sum(stock_value),0) FROM public.tally_stock_by_name WHERE as_of_date = current_setting('seed.date')::date
 UNION ALL SELECT 'stock_raw_qty', coalesce(sum(qty_units),0) FROM public.tally_stock_by_name WHERE as_of_date = current_setting('seed.date')::date
 UNION ALL SELECT 'snapshot_rows', count(*)::numeric FROM public.sku_stock_snapshot WHERE as_of_date = current_setting('seed.date')::date
 UNION ALL SELECT 'snapshot_value', coalesce(sum(stock_value),0) FROM public.sku_stock_snapshot WHERE as_of_date = current_setting('seed.date')::date;

-- sales attribution evidence (real resolver views: v_sales_daily_normalized = mapped, v_sales_unmapped_skus = SKU-unresolved) for the stock month-to-date and the stock day
CREATE TEMP TABLE seed_sales_before ON COMMIT DROP AS
 WITH w(label, d_from, d_to) AS (VALUES ('day', current_setting('seed.date')::date, current_setting('seed.date')::date), ('mtd', date_trunc('month', current_setting('seed.date')::date)::date, current_setting('seed.date')::date))
 SELECT w.label, (SELECT coalesce(sum(billed_amount_value),0) FROM public.tally_sales_vreg_snapshot r WHERE r.voucher_date BETWEEN w.d_from AND w.d_to) raw_value,
  (SELECT coalesce(sum(billed_amount),0) FROM public.v_sales_daily_normalized m WHERE m.sales_date BETWEEN w.d_from AND w.d_to) mapped_value,
  (SELECT coalesce(sum(r.billed_amount_value),0) FROM public.tally_sales_vreg_snapshot r WHERE r.voucher_date BETWEEN w.d_from AND w.d_to AND NOT EXISTS (SELECT 1 FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text)=public.normalize_key(r.tally_item_name))) unmapped_value,
  (SELECT count(*) FROM public.v_sales_unmapped_skus u WHERE u.sales_date BETWEEN w.d_from AND w.d_to) unmapped_rows_view,
  (SELECT count(*) FROM public.tally_sales_vreg_snapshot r WHERE r.voucher_date BETWEEN w.d_from AND w.d_to AND NOT EXISTS (SELECT 1 FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text)=public.normalize_key(r.tally_item_name))) unmapped_rows_raw,
  (SELECT coalesce(sum(billed_amount_value),0) FROM public.tally_sales_vreg_snapshot r JOIN seed_manifest m ON public.normalize_key(m.raw_alias)=public.normalize_key(r.tally_item_name) WHERE r.voucher_date BETWEEN w.d_from AND w.d_to
     AND NOT EXISTS (SELECT 1 FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text)=public.normalize_key(r.tally_item_name))) target_unmapped_value FROM w;

DO $seed$
DECLARE
 v_ref text := current_setting('seed.ref'); v_map jsonb := current_setting('seed.sgmap')::jsonb; v_sg int; v_date date := current_setting('seed.date')::date;
 r record; k record; v_pid int; v_sid bigint; v_traded boolean; v_n int; v_cnt int; v_chain text; v_actor uuid := current_setting('seed.actor')::uuid;
BEGIN
 -- preconditions ------------------------------------------------------------------------------------------------------
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='is_traded_product') THEN
  RAISE EXCEPTION 'SEED_PRECONDITION: migration 20261222110046 is not applied';
 END IF;
 -- the actor must really hold edit rights (the governed writers re-check this through auth.uid(); this gives a clear early failure)
 IF to_regclass('public.user_permissions_canonical') IS NOT NULL THEN
  IF (SELECT count(DISTINCT target) FROM public.user_permissions_canonical WHERE user_id = v_actor AND can_view AND can_edit AND target IN ('module:manage-products','module:tally-inv-mapping')) <> 2 THEN
   RAISE EXCEPTION 'SEED_PRECONDITION: actor % lacks edit permission on module:manage-products and/or module:tally-inv-mapping', v_actor;
  END IF;
 END IF;
 -- every manifest product needs an owner-assigned, complete taxonomy path; no silent default
 FOR r IN SELECT DISTINCT product_item FROM seed_manifest LOOP
  IF jsonb_typeof(v_map) <> 'object' OR NOT (v_map ? r.product_item) OR jsonb_typeof(v_map -> r.product_item) <> 'number' THEN
   RAISE EXCEPTION 'SEED_PRECONDITION: sg_map has no sub_group id for product "%"', r.product_item;
  END IF;
  v_sg := (v_map ->> r.product_item)::int;
  SELECT c.category_name || ' > ' || sc.subcategory_name || ' > ' || pg.group_name || ' > ' || sg.sub_group_name INTO v_chain
   FROM public.sub_groups sg JOIN public.product_groups pg ON pg.id = sg.product_group_id JOIN public.sub_categories sc ON sc.id = pg.sub_category_id JOIN public.categories c ON c.id = sc.category_id WHERE sg.id = v_sg;
  IF v_chain IS NULL THEN RAISE EXCEPTION 'SEED_PRECONDITION: sub_group % for "%" does not exist or has an incomplete category hierarchy', v_sg, r.product_item; END IF;
  RAISE NOTICE 'SEED_TAXONOMY % -> % (%)', r.product_item, v_sg, v_chain;
 END LOOP;
 IF (SELECT count(*) FROM jsonb_object_keys(v_map)) <> (SELECT count(DISTINCT product_item) FROM seed_manifest) THEN RAISE EXCEPTION 'SEED_PRECONDITION: sg_map has entries that are not in the manifest'; END IF;
 IF EXISTS (SELECT 1 FROM seed_manifest GROUP BY public.normalize_key(raw_alias) HAVING count(*) > 1) THEN RAISE EXCEPTION 'SEED_PRECONDITION: manifest alias identity collision'; END IF;
 IF (SELECT count(*) FROM seed_manifest) <> 14 OR (SELECT count(DISTINCT product_item) FROM seed_manifest) <> 8
    OR (SELECT count(DISTINCT (product_item, pack, uom)) FROM seed_manifest) <> 10 THEN RAISE EXCEPTION 'SEED_PRECONDITION: manifest shape is not 8 products / 10 SKUs / 14 aliases'; END IF;
 FOR r IN SELECT m.raw_alias, a.sku_id FROM seed_manifest m JOIN public.sku_aliases a ON public.normalize_key(a.alias_text) = public.normalize_key(m.raw_alias) LOOP
  -- a pre-existing alias is accepted only if it already points at the SKU this manifest line resolves to (checked after SKU resolution below)
  RAISE NOTICE 'SEED_NOTE: alias already registered: % -> sku %', r.raw_alias, r.sku_id;
 END LOOP;
 -- a manifest identity must not already carry an incompatible Sales scope classification (it would turn into CLASSIFICATION_CONFLICT)
 IF to_regclass('public.sales_item_scope') IS NOT NULL AND EXISTS (SELECT 1 FROM seed_manifest m JOIN public.sales_item_scope c ON c.alias_key = public.normalize_key(m.raw_alias) WHERE c.scope NOT IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')) THEN
  RAISE EXCEPTION 'SEED_CONFLICT: a manifest alias already has a Sales scope classification; reconcile in Sales scope administration first';
 END IF;
 -- products and SKUs --------------------------------------------------------------------------------------------------
 FOR r IN SELECT DISTINCT product_item FROM seed_manifest ORDER BY 1 LOOP
  v_pid := NULL; v_sid := NULL;
  SELECT count(*), min(p.id), bool_and(p.is_traded_product) INTO v_cnt, v_pid, v_traded FROM public.products p WHERE public.normalize_key(p.item) = public.normalize_key(r.product_item);
  IF v_cnt > 1 THEN RAISE EXCEPTION 'SEED_AMBIGUOUS: % products match "%"; resolve in the product master first', v_cnt, r.product_item; END IF;
  IF v_cnt = 0 THEN v_pid := NULL; END IF;
  IF v_pid IS NULL THEN
   SELECT c.product_id INTO v_pid FROM public.rpc_create_product(r.product_item, (v_map ->> r.product_item)::int, NULL, 'Active', NULL, NULL, false, false, NULL, NULL, false,
     'EI final closure #641: owner-confirmed traded product (not manufactured by SASV)', v_ref, true) c;
  ELSIF v_traded IS NOT TRUE THEN
   RAISE EXCEPTION 'SEED_CONFLICT: product "%" exists (id %) but is not classified traded; reconcile manually, nothing is reclassified by this seed', r.product_item, v_pid;
  END IF;
  FOR k IN SELECT DISTINCT pack, uom, is_sample FROM seed_manifest WHERE product_item = r.product_item LOOP
   SELECT count(*), min(s.id) INTO v_cnt, v_sid FROM public.product_skus s WHERE s.product_id = v_pid AND s.pack_size = k.pack AND lower(btrim(s.uom)) = lower(k.uom);
   IF v_cnt > 1 THEN RAISE EXCEPTION 'SEED_AMBIGUOUS: % SKUs match product % pack % %', v_cnt, v_pid, k.pack, k.uom; END IF;
   IF v_cnt = 0 THEN v_sid := NULL; END IF;
   IF v_sid IS NULL THEN
    SELECT c.sku_id INTO v_sid FROM public.rpc_create_product_sku(v_pid, k.pack, k.uom, false, k.is_sample,
      'EI final closure #641: traded SKU (pack ' || k.pack || ' ' || k.uom || CASE WHEN k.is_sample THEN ', sample' ELSE '' END || ')', v_ref) c;
   ELSIF (SELECT is_sample FROM public.product_skus WHERE id = v_sid) IS DISTINCT FROM k.is_sample THEN
    RAISE EXCEPTION 'SEED_CONFLICT: SKU % exists with a different sample flag', v_sid;
   END IF;
  END LOOP;
 END LOOP;
 -- aliases through the governed writer ---------------------------------------------------------------------------------
 FOR r IN SELECT m.* FROM seed_manifest m ORDER BY m.ord LOOP
  SELECT count(*), min(s.id) INTO v_cnt, v_sid FROM public.product_skus s JOIN public.products p ON p.id = s.product_id
   WHERE public.normalize_key(p.item) = public.normalize_key(r.product_item) AND s.pack_size = r.pack AND lower(btrim(s.uom)) = lower(r.uom);
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'SEED_AMBIGUOUS: % SKUs resolve for alias % (exactly one required)', v_cnt, r.raw_alias; END IF;
  PERFORM public.upsert_sku_alias(r.raw_alias, v_sid::int, 'EI final closure #641 owner-approved traded mapping, ref ' || v_ref);   -- conflicting existing alias raises
 END LOOP;
 -- PUBLISH: one canonical full refresh of the sales month state under the new mappings, then the mapped stock for the requested date -----------------------------------------------------------
 IF to_regclass('app_private.ei_sales_month_state') IS NOT NULL THEN
  PERFORM app_private.ei_sales_refresh_months(ARRAY(SELECT DISTINCT date_trunc('month', voucher_date)::date FROM app_private.ei_sales_fact));
  UPDATE app_private.ei_sales_month_state SET ready = true;
 END IF;
 v_n := public.push_stock_snapshot_from_aliases(v_date);
 RAISE NOTICE 'SEED_NOTE: snapshot publication processed % godowns for %', v_n, v_date;
END $seed$;

-- AFTER reconciliation and assertions -------------------------------------------------------------------------------------------
CREATE TEMP TABLE seed_after ON COMMIT DROP AS
 SELECT 'stock_unmapped_rows' k, count(*)::numeric v FROM public.v_unmapped_stock_today
 UNION ALL SELECT 'stock_unmapped_value', coalesce(sum(stock_value),0) FROM public.v_unmapped_stock_today
 UNION ALL SELECT 'stock_unmapped_target_value', coalesce(sum(u.stock_value),0) FROM public.v_unmapped_stock_today u JOIN seed_manifest m ON public.normalize_key(m.raw_alias)=public.normalize_key(u.tally_item_name)
 UNION ALL SELECT 'stock_raw_value', coalesce(sum(stock_value),0) FROM public.tally_stock_by_name WHERE as_of_date = current_setting('seed.date')::date
 UNION ALL SELECT 'stock_raw_qty', coalesce(sum(qty_units),0) FROM public.tally_stock_by_name WHERE as_of_date = current_setting('seed.date')::date
 UNION ALL SELECT 'snapshot_rows', count(*)::numeric FROM public.sku_stock_snapshot WHERE as_of_date = current_setting('seed.date')::date
 UNION ALL SELECT 'snapshot_value', coalesce(sum(stock_value),0) FROM public.sku_stock_snapshot WHERE as_of_date = current_setting('seed.date')::date;
CREATE TEMP TABLE seed_sales_after ON COMMIT DROP AS
 WITH w(label, d_from, d_to) AS (VALUES ('day', current_setting('seed.date')::date, current_setting('seed.date')::date), ('mtd', date_trunc('month', current_setting('seed.date')::date)::date, current_setting('seed.date')::date))
 SELECT w.label, (SELECT coalesce(sum(billed_amount_value),0) FROM public.tally_sales_vreg_snapshot r WHERE r.voucher_date BETWEEN w.d_from AND w.d_to) raw_value,
  (SELECT coalesce(sum(billed_amount),0) FROM public.v_sales_daily_normalized m WHERE m.sales_date BETWEEN w.d_from AND w.d_to) mapped_value,
  (SELECT coalesce(sum(r.billed_amount_value),0) FROM public.tally_sales_vreg_snapshot r WHERE r.voucher_date BETWEEN w.d_from AND w.d_to AND NOT EXISTS (SELECT 1 FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text)=public.normalize_key(r.tally_item_name))) unmapped_value,
  (SELECT count(*) FROM public.v_sales_unmapped_skus u WHERE u.sales_date BETWEEN w.d_from AND w.d_to) unmapped_rows_view,
  (SELECT count(*) FROM public.tally_sales_vreg_snapshot r WHERE r.voucher_date BETWEEN w.d_from AND w.d_to AND NOT EXISTS (SELECT 1 FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text)=public.normalize_key(r.tally_item_name))) unmapped_rows_raw,
  (SELECT coalesce(sum(billed_amount_value),0) FROM public.tally_sales_vreg_snapshot r JOIN seed_manifest m ON public.normalize_key(m.raw_alias)=public.normalize_key(r.tally_item_name) WHERE r.voucher_date BETWEEN w.d_from AND w.d_to
     AND NOT EXISTS (SELECT 1 FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text)=public.normalize_key(r.tally_item_name))) target_unmapped_value FROM w;
DO $assert$
DECLARE b record; sb record; bad int; v_date date := current_setting('seed.date')::date;
BEGIN
 IF (SELECT count(*) FROM seed_manifest m JOIN public.sku_aliases a ON public.normalize_key(a.alias_text)=public.normalize_key(m.raw_alias)) <> 14 THEN RAISE EXCEPTION 'SEED_ASSERT: 14 aliases not all registered'; END IF;
 SELECT count(*) INTO bad FROM seed_manifest m JOIN public.sku_aliases a ON public.normalize_key(a.alias_text)=public.normalize_key(m.raw_alias)
   JOIN public.product_skus s ON s.id=a.sku_id JOIN public.products p ON p.id=s.product_id
  WHERE NOT (p.is_traded_product AND public.normalize_key(p.item)=public.normalize_key(m.product_item) AND s.pack_size=m.pack AND lower(btrim(s.uom))=lower(m.uom) AND s.is_sample=m.is_sample);
 IF bad > 0 THEN RAISE EXCEPTION 'SEED_ASSERT: % aliases resolve to an unexpected product/SKU', bad; END IF;
 IF (SELECT v FROM seed_after WHERE k='stock_unmapped_target_value') <> 0 THEN RAISE EXCEPTION 'SEED_ASSERT: residual unmapped stock remains for the 14 aliases'; END IF;
 IF (SELECT v FROM seed_after WHERE k='stock_raw_value') IS DISTINCT FROM (SELECT v FROM seed_before WHERE k='stock_raw_value')
    OR (SELECT v FROM seed_after WHERE k='stock_raw_qty') IS DISTINCT FROM (SELECT v FROM seed_before WHERE k='stock_raw_qty') THEN RAISE EXCEPTION 'SEED_ASSERT: raw stock changed'; END IF;
 -- raw = mapped snapshot + genuine residual, quantity and value (existing mapped rows replaced by identical recomputation)
 IF round((SELECT v FROM seed_after WHERE k='snapshot_value') + (SELECT v FROM seed_after WHERE k='stock_unmapped_value'), 2)
    <> round((SELECT v FROM seed_after WHERE k='stock_raw_value'), 2) THEN
  RAISE EXCEPTION 'SEED_ASSERT: raw value % <> mapped % + residual %', (SELECT v FROM seed_after WHERE k='stock_raw_value'), (SELECT v FROM seed_after WHERE k='snapshot_value'), (SELECT v FROM seed_after WHERE k='stock_unmapped_value');
 END IF;
 IF EXISTS (SELECT 1 FROM public.sku_stock_snapshot WHERE as_of_date=v_date GROUP BY sku_id, godown_id HAVING count(*)>1) THEN RAISE EXCEPTION 'SEED_ASSERT: duplicate snapshot grain'; END IF;
 SELECT count(*) INTO bad FROM (SELECT DISTINCT a.sku_id FROM seed_manifest m JOIN public.sku_aliases a ON public.normalize_key(a.alias_text)=public.normalize_key(m.raw_alias)
   JOIN public.tally_stock_by_name t ON public.normalize_key(t.tally_item_name)=public.normalize_key(m.raw_alias) AND t.as_of_date=v_date) x
  WHERE NOT EXISTS (SELECT 1 FROM public.sku_stock_snapshot k WHERE k.sku_id=x.sku_id AND k.as_of_date=v_date);
 IF bad > 0 THEN RAISE EXCEPTION 'SEED_ASSERT: % mapped SKUs with source stock are missing from the stock snapshot', bad; END IF;
 FOR b IN SELECT * FROM seed_before LOOP
  RAISE NOTICE 'SEED_RECON % before=% after=%', b.k, b.v, (SELECT x.v FROM seed_after x WHERE x.k = b.k);
 END LOOP;
 -- sales attribution: raw never changes; everything the manifest names leaves 'unresolved'; value moves unresolved -> mapped (or to a godown residual), nothing disappears
 FOR sb IN SELECT b2.label, b2.raw_value rb, a2.raw_value ra, b2.mapped_value mb, a2.mapped_value ma, b2.unmapped_value ub, a2.unmapped_value ua, a2.target_unmapped_value ta FROM seed_sales_before b2 JOIN seed_sales_after a2 USING (label) LOOP
  RAISE NOTICE 'SEED_SALES_RECON % raw=% mapped % -> % sku_unresolved % -> % (manifest names still unresolved: %)', sb.label, sb.ra, sb.mb, sb.ma, sb.ub, sb.ua, sb.ta;
  IF sb.rb <> sb.ra THEN RAISE EXCEPTION 'SEED_ASSERT: raw sales changed (%)', sb.label; END IF;
  IF (SELECT unmapped_rows_view <> unmapped_rows_raw FROM seed_sales_after WHERE label = sb.label) THEN RAISE EXCEPTION 'SEED_ASSERT: v_sales_unmapped_skus disagrees with the alias anti-join (%)', sb.label; END IF;
  IF sb.ta <> 0 THEN RAISE EXCEPTION 'SEED_ASSERT: manifest names still unresolved in sales (%)', sb.label; END IF;
  IF sb.ma < sb.mb OR sb.ua > sb.ub THEN RAISE EXCEPTION 'SEED_ASSERT: sales attribution moved the wrong way (%)', sb.label; END IF;
  IF sb.ra < sb.ma + sb.ua THEN RAISE EXCEPTION 'SEED_ASSERT: mapped + unresolved exceeds raw (%)', sb.label; END IF;
  IF round((sb.ma - sb.mb) - (sb.ub - sb.ua), 2) > 0 THEN RAISE EXCEPTION 'SEED_ASSERT: mapped value grew by more than the unresolved value removed (%)', sb.label; END IF;
 END LOOP;
 IF to_regprocedure('periodic_private.sales_raw_unmapped(date,date)') IS NOT NULL THEN
  RAISE NOTICE 'SEED_SALES_RECON 21Dec %', periodic_private.sales_raw_unmapped('2026-12-21','2026-12-21');
  RAISE NOTICE 'SEED_SALES_RECON 1-21Dec %', periodic_private.sales_raw_unmapped('2026-12-01','2026-12-21');
 END IF;
END $assert$;
-- SKU activation status (activation is never forced here)
SELECT s.id AS sku_id, p.item, s.pack_size, s.uom, s.is_sample, s.is_active, costing.fn_sku_activation_missing_items(s.id, s.product_id)->'missing' AS activation_missing
FROM seed_manifest m JOIN public.sku_aliases a ON public.normalize_key(a.alias_text)=public.normalize_key(m.raw_alias)
JOIN public.product_skus s ON s.id=a.sku_id JOIN public.products p ON p.id=s.product_id GROUP BY s.id, p.item ORDER BY p.item, s.pack_size DESC;
\if :commit
 \echo 'COMMIT requested'
 COMMIT;
\else
 \echo 'DRY RUN: rolling back (pass -v commit=1 to commit)'
 ROLLBACK;
\endif
