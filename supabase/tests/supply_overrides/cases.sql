\set ON_ERROR_STOP 1
SET client_min_messages = notice;
\set jan '''2027-01-01'''
CREATE TABLE system_qty AS SELECT product_id, month_start, final_make_qty FROM v_product_bulk_consolidated_effective;

-- Parity: with every month planned at the system quantity, every delta is zero, so the function's carry and rounding equal the view's.
BEGIN;
INSERT INTO manual_plan_sets (id, title) VALUES (90, 'Parity');
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) SELECT 90, product_id, month_start, final_make_qty FROM system_qty;
SELECT expect('parity: apply all months', as_user(1, 'select * from apply_manual_plan_set(90,null,null,0)'), 'ok');
SELECT expect('parity: rows compared', (SELECT count(*) FROM production_qty_overrides WHERE is_active), (SELECT count(*) FROM system_qty));
SELECT expect('parity: no difference from the view', (SELECT count(*) FROM production_qty_overrides WHERE delta_units <> 0), 0::bigint);
ROLLBACK;

-- Every month at an unrelated quantity still ends exactly at the plan, although carry changes month to month.
BEGIN;
INSERT INTO manual_plan_sets (id, title) VALUES (91, 'Year');
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty)
 SELECT 91, product_id, month_start, (product_id * 13 + extract(month FROM month_start)::int * 71) % 500 FROM system_qty WHERE extract(month FROM month_start) <> 6;
SELECT expect('periods: apply 11 of 12 months', as_user(1, 'select * from apply_manual_plan_set(91,null,null,0)'), 'ok');
SELECT expect('periods: every planned product and month equals the plan',
 (SELECT count(*) FROM manual_plan_lines l JOIN v_product_bulk_consolidated_effective e USING (product_id, month_start) WHERE l.set_id = 91 AND e.final_make_qty <> l.proposed_qty), 0::bigint);
SELECT expect('periods: the unplanned month has no override', (SELECT count(*) FROM production_qty_overrides WHERE month_start = '2027-06-01'), 0::bigint);
ROLLBACK;

-- One system quantity for every account, and an apply by either editor gives the plan quantity to everyone.
BEGIN;
SELECT expect('same system quantity with and without Forecast Console', fin_as(1,2,'2027-02-01'), fin_as(5,2,'2027-02-01')), expect('read-only sees it too', fin_as(2,2,'2027-02-01'), fin(2,'2027-02-01'));
SELECT expect('no access sees nothing', fin_as(3,2,'2027-02-01'), NULL::numeric), expect('external reviewer sees nothing', fin_as(4,2,'2027-02-01'), NULL::numeric);
SELECT expect('targets stay hidden from the editor', as_user(1, 'do $d$ begin if exists (select 1 from fixture_target) then raise exception ''visible''; end if; end $d$'), 'ok');
INSERT INTO manual_plan_sets (id, title) VALUES (40, 'Feb'); INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (40,2,'2027-02-01',500);
SELECT expect('apply by the editor without Forecast Console', as_user(1, 'select * from apply_manual_plan_set(40,null,null,0)'), 'ok');
SELECT expect('plan quantity for both editors and for planning', fin_as(1,2,'2027-02-01') || '/' || fin_as(5,2,'2027-02-01') || '/' || fin(2,'2027-02-01'), '500/500/500');
CREATE TEMP TABLE by_one ON COMMIT DROP AS SELECT state() s;
SELECT as_user(5, 'select * from apply_manual_plan_set(40,null,null,0)');
SELECT expect('the other editor applies the same result', state(), (SELECT s FROM by_one));
ROLLBACK;

-- First apply
INSERT INTO manual_plan_sets (id, title) VALUES (2, 'January'), (23, 'January again'), (30, 'Empty'), (31, 'March');
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty)
 SELECT 2, v.p, :jan, v.q FROM (VALUES (1,500), (2,200), (3,80), (4,0), (6,95.5)) v(p, q);
SELECT expect('system quantity before', fin(2,:jan), 200::numeric);
SELECT expect('apply: draft', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 'ok');
SELECT expect('above forecast', fin(1,:jan), 500::numeric), expect('equal to forecast', fin(2,:jan), 200::numeric),
       expect('below forecast', fin(3,:jan), 80::numeric), expect('zero is final', fin(4,:jan), 0::numeric), expect('no batch size', fin(6,:jan), 95.5);
SELECT expect('absent product keeps the system quantity', fin(5,:jan), (SELECT final_make_qty FROM system_qty WHERE product_id = 5 AND month_start = :jan));
SELECT expect('only planned products have overrides', (SELECT count(*) FROM production_qty_overrides), 5::bigint);
SELECT expect('status set by the server', status(2), 'applied');
SELECT expect('author recorded', (SELECT count(*) FROM production_qty_overrides WHERE created_by = '00000000-0000-0000-0000-000000000001'), 5::bigint);
SELECT expect('rollups marked for refresh', (SELECT last_requested IS NOT NULL FROM supply_rollup_refresh_queue), true);

-- Downstream: batch plan and materials use the applied quantity in the same unit; traded products never appear.
INSERT INTO batch_plan_headers VALUES (1, 'Jan', '2027-01-01', '2027-02-01');
SELECT fill_batch_plan_header(1);
SELECT expect('batch plan = final quantity', (SELECT sum(final_make_qty) FROM batch_plan_lines), (SELECT sum(final_make_qty) FROM v_product_bulk_consolidated_effective WHERE month_start = :jan));
SELECT expect('batch plan: plan quantity', (SELECT final_make_qty FROM batch_plan_lines WHERE product_id = 1), 500::numeric);
SELECT expect('batch plan: zeroed, traded, inactive absent', (SELECT count(*) FROM batch_plan_lines WHERE product_id IN (4,7,8,9)), 0::bigint);
SELECT mrp_rm_plan_rebuild_month(:jan);
SELECT expect('materials follow the plan', (SELECT round(planned_total_rm_qty, 6) FROM mrp_rm_plan_monthly WHERE rm_stock_item_id = 900),
 (SELECT round(sum(final_make_qty) / (10 * 0.8) * 4, 6) FROM v_product_bulk_consolidated_effective WHERE month_start = :jan AND product_id IN (1,3,4,5)));

-- Repeat
CREATE TEMP TABLE kept_state AS SELECT state() s;
SELECT expect('re-apply', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 'ok');
SELECT expect('re-apply changes nothing', state(), (SELECT s FROM kept_state));
-- Installed desktop sequence: undo, apply, second RPC with null dates, status update.
SELECT expect('desktop 6.10.0 sequence', as_user(1, 'select rollback_manual_plan_apply(p_set_id => 2)') || as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)')
 || as_user(1, 'select * from apply_production_overrides(null,null)') || as_user(1, 'update manual_plan_sets set status=''applied'' where id=2'), 'okokokok');
SELECT expect('desktop sequence gives the same result', state(), (SELECT s FROM kept_state));

-- Changed targets, including a removed and an added line
UPDATE manual_plan_lines SET proposed_qty = 620 WHERE set_id = 2 AND product_id = 1;
DELETE FROM manual_plan_lines WHERE set_id = 2 AND product_id = 3;
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (2, 5, :jan, 10);
SELECT expect('apply after changes', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 'ok');
SELECT expect('changed target', fin(1,:jan), 620::numeric), expect('added target', fin(5,:jan), 10::numeric),
       expect('removed target returns to system', fin(3,:jan), (SELECT final_make_qty FROM system_qty WHERE product_id = 3 AND month_start = :jan));
-- The same product switched off a second time used to break uq_pqo_active_triple.
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (2, 3, :jan, 80);
SELECT as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)');
DELETE FROM manual_plan_lines WHERE set_id = 2 AND product_id = 3;
SELECT expect('second removal of the same line', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 'ok');

-- Failures leave the earlier apply intact
UPDATE kept_state SET s = state();
CREATE TEMP TABLE before_final AS SELECT product_id, final_make_qty FROM v_product_bulk_consolidated_effective WHERE month_start = :jan;
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (2, 8, :jan, 40);
SELECT expect('inactive product with a quantity is refused by name', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'),
 '22023 These products are not in the production plan, so their quantity would never reach batch planning: Retired (Jan 2027).');
SELECT expect('refusal changes nothing', state(), (SELECT s FROM kept_state));
UPDATE manual_plan_lines SET proposed_qty = 0 WHERE set_id = 2 AND product_id = 8;
SELECT expect('inactive product at zero is accepted', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 'ok');
SELECT expect('and gets no override', (SELECT count(*) FROM production_qty_overrides WHERE product_id = 8), 0::bigint);
DELETE FROM manual_plan_lines WHERE product_id = 8;
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (2, 10, :jan, 5);
SELECT expect('product without a forecast is refused', left(as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 5), '22023');
DELETE FROM manual_plan_lines WHERE product_id = 10;
UPDATE manual_plan_lines SET proposed_qty = 777 WHERE set_id = 2 AND product_id = 1;
CREATE FUNCTION fail_late() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'canceling statement due to statement timeout' USING ERRCODE = '57014'; END $$;
CREATE TRIGGER fail_late BEFORE UPDATE ON manual_plan_sets FOR EACH ROW EXECUTE FUNCTION fail_late();
SELECT expect('failure in the last step', left(as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 5), '57014');
DROP TRIGGER fail_late ON manual_plan_sets;
SELECT expect('earlier overrides survive a failed re-apply', state(), (SELECT s FROM kept_state));
SELECT expect('and planning still sees them', (SELECT count(*) FROM before_final b WHERE fin(b.product_id,:jan) IS DISTINCT FROM b.final_make_qty), 0::bigint);
UPDATE manual_plan_lines SET proposed_qty = 620 WHERE set_id = 2 AND product_id = 1;

-- Traded products
SELECT expect('traded product cannot enter a plan', left(as_user(1, 'insert into manual_plan_lines (set_id, product_id, month_start, proposed_qty) values (2,7,''2027-01-01'',5)'), 5), '23514');
SELECT expect('traded product is not in the production plan', (SELECT count(*) FROM v_product_bulk_consolidated_effective WHERE product_id = 7), 0::bigint);
BEGIN;
UPDATE products SET is_traded_product = false WHERE id = 7; INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (2,7,:jan,5);
UPDATE products SET is_traded_product = true WHERE id = 7;
SELECT expect('product reclassified as traded is refused', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)') LIKE '22023%Traded (Jan 2027)%', true);
ROLLBACK;

-- Permissions
SELECT expect('state before permission checks', state(), (SELECT s FROM kept_state));
SELECT expect('read-only: apply refused', left(as_user(2, 'select * from apply_manual_plan_set(2,null,null,0)'), 5), '42501'), expect('read-only: undo refused', left(as_user(2, 'select rollback_manual_plan_apply(null,2,null)'), 5), '42501'),
       expect('read-only: staging apply refused', left(as_user(2, 'select * from apply_production_overrides(''2027-01-01'',''2027-01-01'')'), 5), '42501'),
       expect('no access: apply refused', left(as_user(3, 'select * from apply_manual_plan_set(2,null,null,0)'), 5), '42501'), expect('no access: undo refused', left(as_user(3, 'select rollback_manual_plan_apply(null,2,null)'), 5), '42501'),
       expect('external reviewer: apply refused', left(as_user(4, 'select * from apply_manual_plan_set(2,null,null,0)'), 5) <> 'ok', true), expect('external reviewer: undo refused', as_user(4, 'select rollback_manual_plan_apply(null,2,null)') <> 'ok', true);
SELECT expect('anonymous has no execute', has_function_privilege('anon','apply_manual_plan_set(bigint,date,date,numeric)','execute') OR has_function_privilege('anon','rollback_manual_plan_apply(date,bigint,date)','execute'), false);
SELECT expect('refused accounts changed nothing', state(), (SELECT s FROM kept_state));
SELECT expect('caller rights kept', (SELECT bool_or(prosecdef) FROM pg_proc WHERE proname IN ('apply_manual_plan_set','apply_production_overrides','rollback_manual_plan_apply')), false);

-- Empty, unknown and out-of-window plans
SELECT expect('empty plan', as_user(1, 'select * from apply_manual_plan_set(30,null,null,0)'), '22023 This plan has no lines to apply.');
SELECT expect('empty plan stays draft', status(30), 'draft');
SELECT expect('unknown plan', left(as_user(1, 'select * from apply_manual_plan_set(999,null,null,0)'), 5), 'P0002');
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (30, 1, '2026-12-01', 5);
SELECT expect('past month cannot be recalculated', as_user(1, 'select * from apply_manual_plan_set(30,null,null,0)'), '22023 This plan has months outside the current planning window (Jan 2027 to Dec 2027).');
UPDATE manual_plan_lines SET month_start = '2027-01-15' WHERE set_id = 30;
SELECT expect('mid-month date', as_user(1, 'select * from apply_manual_plan_set(30,null,null,0)') LIKE '22023 Plan month 2027-01-15%', true);
UPDATE manual_plan_lines SET month_start = '2028-02-01' WHERE set_id = 30;
SELECT expect('later than the window', left(as_user(1, 'select * from apply_manual_plan_set(30,null,null,0)'), 5), '22023');
SELECT expect('refusals changed nothing', state(), (SELECT s FROM kept_state));

-- Other plans: another month is untouched; the same month is taken over and the older plan returns to draft; undo is exact.
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (31, 1, '2027-03-01', 44), (31, 1, '2026-12-01', 9);
INSERT INTO production_qty_overrides (product_id, month_start, delta_units, reason) VALUES (1, '2026-12-01', -7, 'Manual set #31');
SELECT expect('plan with a past and a current month', as_user(1, 'select * from apply_manual_plan_set(31,null,null,0)'), 'ok');
SELECT expect('current month applied', fin(1,'2027-03-01'), 44::numeric), expect('past month kept as applied', (SELECT delta_units FROM production_qty_overrides WHERE month_start = '2026-12-01'), -7::numeric), expect('January untouched', fin(1,:jan), 620::numeric);
INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (23, 1, :jan, 300);
SELECT expect('second January plan', as_user(1, 'select * from apply_manual_plan_set(23,null,null,0)'), 'ok');
SELECT expect('newer plan rules', fin(1,:jan), 300::numeric), expect('older plan is draft again', status(2), 'draft'), expect('unrelated plan stays applied', status(31), 'applied');
SELECT expect('older plan no longer affects others', fin(5,:jan), (SELECT final_make_qty FROM system_qty WHERE product_id = 5 AND month_start = :jan));
SELECT expect('undo plan 2', as_user(1, 'select rollback_manual_plan_apply(null,2,null)'), 'ok');
SELECT expect('plan 23 survives undo of plan 2', fin(1,:jan), 300::numeric);
-- A line deleted after the apply no longer leaves an override behind, by re-apply or by undo.
DELETE FROM manual_plan_lines WHERE set_id = 23; INSERT INTO manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (23, 2, '2027-02-01', 10);
SELECT expect('plan moved to February', as_user(1, 'select * from apply_manual_plan_set(23,null,null,0)'), 'ok');
SELECT expect('January leftovers removed', (SELECT count(*) FROM production_qty_overrides WHERE is_active AND month_start = :jan), 0::bigint);
DELETE FROM manual_plan_lines WHERE set_id = 23;
SELECT expect('undo without lines', as_user(1, 'select rollback_manual_plan_apply(null,23,null)'), 'ok'), expect('undo 31', as_user(1, 'select rollback_manual_plan_apply(null,31,null)'), 'ok');
SELECT expect('all plans undone: planning equals the system', (SELECT count(*) FROM system_qty s JOIN v_product_bulk_consolidated_effective e USING (product_id, month_start) WHERE s.final_make_qty <> e.final_make_qty), 0::bigint);
SELECT expect('statuses', status(2) || status(23) || status(31), 'draftdraftdraft');
