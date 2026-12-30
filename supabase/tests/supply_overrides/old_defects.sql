-- Proves, on the previous functions, the defects this package corrects. Everything is rolled back.
BEGIN;
INSERT INTO public.manual_plan_sets (id, title) VALUES (2, 'Jan'), (23, 'Other');
INSERT INTO public.manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (2,1,'2027-01-01',500), (2,3,'2027-01-01',80), (23,1,'2027-01-01',300);
SELECT expect('old: apply works', as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)'), 'ok');
SELECT expect('old: a product absent from the plan was cut to zero', fin(5,'2027-01-01'), 0::numeric);
SELECT as_user(1, 'select * from apply_manual_plan_set(2,null,null,0)');
SELECT expect('old: a second apply lost the plan (system quantity came back)', fin(1,'2027-01-01'), 150::numeric);
SELECT expect('old: a read-only undo looked successful', as_user(2, 'select rollback_manual_plan_apply(null,2,null)'), 'ok');
SELECT as_user(1, 'select rollback_manual_plan_apply(null,2,null)');
SELECT as_user(1, 'select * from apply_manual_plan_set(23,null,null,0)');
SELECT as_user(1, 'select rollback_manual_plan_apply(null,2,null)');
SELECT expect('old: undoing plan 2 also removed plan 23', (SELECT count(*) FROM production_qty_overrides WHERE reason = 'Manual set #23'), 0::bigint);
INSERT INTO public.manual_plan_sets (id, title) VALUES (40, 'Feb');
INSERT INTO public.manual_plan_lines (set_id, product_id, month_start, proposed_qty) VALUES (40,2,'2027-02-01',500);
SELECT as_user(1, 'select * from apply_manual_plan_set(40,null,null,0)');
SELECT expect('old: the editor sees the plan quantity', fin_as(1,2,'2027-02-01'), 500::numeric);
SELECT expect('old: planning with Forecast Console sees 1000 more', fin_as(5,2,'2027-02-01'), 1500::numeric);
ROLLBACK;
