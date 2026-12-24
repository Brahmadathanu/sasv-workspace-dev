\set ON_ERROR_STOP on
-- IND final server correction (#641) acceptance.  Included by ind-canonical-641-coupled.sql at the point where the REAL candidate (20261222190036) and the REAL
-- canonical IND migration (20261223120000) are applied on the production-shaped chain fixture.  The three recurring-acquisition migrations are applied too, so cron
-- job 86's function is the production one.  Everything here is discarded by ROLLBACK TO SAVEPOINT at the end.  Disposable fixture only.
SAVEPOINT ind_final_641;
SET search_path TO public;
SET LOCAL app.ind_publication_run='migration-641';   -- owner-only seed marker of the canonical write guard (API roles can never pass it)

\ir ind-final-641-seed.sql

-- ================= P. pre-image: what the defect looks like, and the state the rollback must restore =============================================================
-- live production stores the option as security_invoker=t (not true); the fixture matches it
ALTER VIEW public.v_stock_current_by_item SET (security_invoker='t');
DO $$ BEGIN PERFORM pg_temp.fail_if((SELECT reloptions::text FROM pg_class WHERE oid='public.v_stock_current_by_item'::regclass)<>'{security_barrier=true,security_invoker=t}','fixture option text matches live'); END $$;
CREATE TEMP TABLE f_pre AS
 SELECT 'fn' k, p.oid::regprocedure::text n, md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text v
   FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace,'periodic_private'::regnamespace) AND p.prokind='f'
 UNION ALL SELECT 'view', c.oid::regclass::text, md5(pg_get_viewdef(c.oid,true))||'|'||pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'')
   FROM pg_class c WHERE c.relkind='v' AND c.relnamespace IN ('public'::regnamespace,'app_private'::regnamespace)
 UNION ALL SELECT 'col', c.relname||'.'||a.attname, format_type(a.atttypid,a.atttypmod) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
   WHERE a.attnum>0 AND NOT a.attisdropped AND c.relname IN ('v_stock_current_by_item','v_item_consumption_ind_monthly','v_item_consumption_monthly_by_item');
CREATE TEMP TABLE f_pre_alias AS SELECT * FROM public.inv_stock_item_alias;
CREATE TEMP TABLE f_pre_purch AS SELECT * FROM public.fx_purchases_by_item;
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM f_pre WHERE n='v_stock_current_by_item' AND v LIKE '3745ce177ff4a24c45ea8da2d5ec35b9|%')<>1,'fixture view is not the production preimage');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM f_pre WHERE n='app_private.ind_enqueue_closed_months_v1()' AND v LIKE '672ad87cb92ddbc8dd80f8657d7c6af6|%')<>1,'job 86 function is not the production one');
 -- the defect: six retired names make the stock unknown, A5 is unmapped, the case variant loses its consumption
 PERFORM pg_temp.fail_if(pg_temp.stock(2673) IS NOT NULL OR pg_temp.stock(2685) IS NOT NULL OR pg_temp.stock(2813) IS NOT NULL,'pre: stale aliases must withhold the stock');
 PERFORM pg_temp.fail_if(pg_temp.has_stock_row(2663),'pre: A5 has no current alias');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=2806)<>0,'pre: the case variant loses its consumption in the exact-name join');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=2663)<>0,'pre: A5 has no mapped consumption');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM f_pre_purch WHERE item IN (2681,2685))<>2,'pre: purchases resolve');
 RAISE NOTICE 'OK F1 pre-image reproduces the production defect (6 withheld stocks, A5 unmapped, case-variant consumption lost)';
END $$;
TRUNCATE app_private.fx_projection_log;
-- production baseline: the pre-correction implementation on the production-scale populations (measured, never asserted: it is the comparison)
\if :{?scale_baseline}
\set scale_phase baseline
\ir ind-final-641-scale.sql
\endif

-- ================= M. the real migration, preimage guard intact ======================================================================================================
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
SET search_path TO public;
CREATE TEMP TABLE f_post AS
 SELECT 'fn' k, p.oid::regprocedure::text n, md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text v
   FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace,'periodic_private'::regnamespace) AND p.prokind='f'
 UNION ALL SELECT 'view', c.oid::regclass::text, md5(pg_get_viewdef(c.oid,true))||'|'||pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'')
   FROM pg_class c WHERE c.relkind='v' AND c.relnamespace IN ('public'::regnamespace,'app_private'::regnamespace);
DO $$ BEGIN RAISE NOTICE 'OK F2 migration applied with its preimage guard intact'; END $$;

-- ================= A. alias lifecycle ===============================================================================================================================
DO $$ DECLARE r record; BEGIN
 -- exactly the 8 retirements, history preserved
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias)<>8,'exactly 8 retired');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias AND id IN (1868,1867,1862,1875,1892,2121,2129,1863))<>8,'the 8 named aliases');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM f_pre_alias p JOIN public.inv_stock_item_alias a USING (id) WHERE (p.inv_stock_item_id,p.status,p.alias_key,p.source_kind,p.source_system,p.tally_item_name)
     IS DISTINCT FROM (a.inv_stock_item_id,a.status,a.alias_key,a.source_kind,a.source_system,a.tally_item_name)),'identity, status and key of every alias unchanged');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM public.inv_stock_item_alias a WHERE NOT is_current_stock_alias AND (last_updated_by IS NOT NULL OR created_by IS NOT NULL OR note NOT LIKE '%Retired as a current stock name by the IND final correction%')),'audit note present, no invented actor');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE is_current_stock_alias)<>(SELECT count(*) FROM f_pre_alias)-8+1,'every other alias stays current (plus A5)');
 -- the governed A5 mapping
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)' AND inv_stock_item_id=2663 AND status='mapped' AND is_current_stock_alias AND source_kind='consumable' AND source_system='tally')<>1,'A5 mapped once to 2663');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE alias_key='bleaching powder')<>1,'no duplicate Bleaching Powder alias');
 -- historical resolution parity: purchases (4 rows, 3,447.24) and every old name still resolves to the same item
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.fx_purchase p JOIN public.inv_stock_item_alias a ON a.alias_key=public.normalise_alias_key(p.tally_item_name) AND a.status='mapped' WHERE p.tally_item_name IN ('Stapler Pin No. 10','Surgical Cotton - 300 G (400 G)'))<>4 OR (SELECT sum(p.amount) FROM public.fx_purchase p JOIN public.inv_stock_item_alias a ON a.alias_key=public.normalise_alias_key(p.tally_item_name) AND a.status='mapped' WHERE p.tally_item_name IN ('Stapler Pin No. 10','Surgical Cotton - 300 G (400 G)'))<>3447.24,'old-name purchases: 4 rows / 3447.24 still attributed');
 PERFORM pg_temp.fail_if(EXISTS (SELECT * FROM f_pre_purch EXCEPT SELECT * FROM public.fx_purchases_by_item) OR EXISTS (SELECT * FROM public.fx_purchases_by_item EXCEPT SELECT * FROM f_pre_purch),'purchase attribution unchanged');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.fx_purchase p JOIN public.inv_stock_item_alias a ON a.alias_key=public.normalise_alias_key(p.tally_item_name) AND a.status='mapped' AND NOT a.is_current_stock_alias)<>10,'all 10 historical purchase rows resolve through retired aliases');
 -- projection workload: exactly one statement-level firing per statement (the retirement UPDATE and the A5 INSERT)
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.fx_projection_log WHERE op='UPDATE' AND n=8)<>1 OR (SELECT count(*) FROM app_private.fx_projection_log WHERE op='INSERT' AND n=1)<>1
   OR (SELECT count(*) FROM app_private.fx_projection_log)<>2,'projection triggers: one UPDATE statement (8 rows) and one INSERT statement (1 row)');
 -- the current stock of the six items and A5
 PERFORM pg_temp.fail_if(pg_temp.stock(2673)<>10 OR pg_temp.stock(2674)<>11 OR pg_temp.stock(2681)<>12 OR pg_temp.stock(2685)<>13 OR pg_temp.stock(2803)<>14 OR pg_temp.stock(2813)<>15,'six current stock positions');
 PERFORM pg_temp.fail_if(pg_temp.stock(2663)<>7,'A5 stock');
 PERFORM pg_temp.fail_if(pg_temp.stock(2806)<>3,'case-variant Bleaching powder resolves to the single alias');
 PERFORM pg_temp.fail_if(pg_temp.stock(9210)<>7,'two valid simultaneous current aliases are summed');
 RAISE NOTICE 'OK A1 eight exact retirements, history and purchases preserved, A5 mapped once, projection workload 2 statements';
END $$;
-- a retired alias cannot be silently reactivated or re-pointed
SELECT pg_temp.expect_fail($q$UPDATE public.inv_stock_item_alias SET is_current_stock_alias=true WHERE id=1868$q$,'IND_ALIAS_REACTIVATION');
SELECT pg_temp.expect_fail($q$DELETE FROM public.inv_stock_item_alias WHERE id=1868$q$,'IND_ALIAS_RETIRED_DELETE');
SELECT pg_temp.expect_fail($q$UPDATE public.inv_stock_item_alias SET inv_stock_item_id=2673 WHERE id=1868$q$,'IND_ALIAS_RETIRED_IDENTITY');
SELECT pg_temp.expect_fail($q$UPDATE public.inv_stock_item_alias SET status='unmapped' WHERE id=1868$q$,'IND_ALIAS_RETIRED_IDENTITY');
SELECT pg_temp.expect_fail($q$INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key) VALUES (2663,'Copier Paper - A5 (80 GSM)','tally','mapped','consumable','copier paper - a5 (80 gsm)')$q$,'inv_stock_item_alias_uk');
-- the session setting alone is never enough: an API role that sets it (and a reason) is still refused; so is delete, truncate and a re-pointed identity
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['authenticated','service_role'] LOOP
  EXECUTE format('SET LOCAL ROLE %I',r);
  PERFORM set_config('app.ind_alias_reactivation','approved',true); PERFORM set_config('app.ind_alias_change_reason','spoofed by an API caller',true);
  BEGIN UPDATE public.inv_stock_item_alias SET is_current_stock_alias=true WHERE id=1868; RAISE EXCEPTION 'SPOOF-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.inv_stock_item_alias SET inv_stock_item_id=2673 WHERE id=1868; RAISE EXCEPTION 'SPOOF-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.inv_stock_item_alias SET tally_item_name='x' WHERE id=1868; RAISE EXCEPTION 'SPOOF-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN DELETE FROM public.inv_stock_item_alias WHERE id=1868; RAISE EXCEPTION 'SPOOF-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.inv_stock_item_alias SET is_current_stock_alias=false WHERE id=2154; RAISE EXCEPTION 'SPOOF-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;   -- retiring a current name is a lifecycle change too
  RESET ROLE;
 END LOOP;
 PERFORM set_config('app.ind_alias_reactivation','',true); PERFORM set_config('app.ind_alias_change_reason','',true);
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias)<>8,'spoofed attempts changed nothing');
 -- unrelated rows (any other alias, including RM/PM kinds) stay fully editable by the API role
 SET LOCAL ROLE authenticated;
 UPDATE public.inv_stock_item_alias SET note='ordinary edit' WHERE id=2154;
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key) VALUES (2663,'Fx Other Name','tally','mapped','rm','fx other name');
 DELETE FROM public.inv_stock_item_alias WHERE alias_key='fx other name';
 RESET ROLE;
 UPDATE public.inv_stock_item_alias a SET note=p.note FROM f_pre_alias p WHERE p.id=a.id AND a.id=2154;
 BEGIN TRUNCATE public.inv_stock_item_alias; RAISE EXCEPTION 'TRUNCATE-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- an authorised role needs BOTH the approval and a stated reason
 BEGIN PERFORM set_config('app.ind_alias_reactivation','approved',true); UPDATE public.inv_stock_item_alias SET is_current_stock_alias=true WHERE id=1868; RAISE EXCEPTION 'NOT-REFUSED';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('app.ind_alias_reactivation','approved',true); PERFORM set_config('app.ind_alias_change_reason','owner-approved test cycle for the acceptance',true);
 UPDATE public.inv_stock_item_alias SET is_current_stock_alias=true WHERE id=1868;
 PERFORM pg_temp.fail_if(pg_temp.stock(2663) IS NOT NULL,'an approved reactivation makes the item ambiguous again (two current aliases, one in source)');
 UPDATE public.inv_stock_item_alias SET is_current_stock_alias=false WHERE id=1868;
 PERFORM set_config('app.ind_alias_reactivation','',true); PERFORM set_config('app.ind_alias_change_reason','',true);
 PERFORM pg_temp.fail_if(pg_temp.stock(2663)<>7,'restored after the approved cycle');
 -- INSERT: the default (current) stays ordinary; an explicitly retired insert needs the same authority, approval and reason (an API caller can never create one, spoof or not)
 FOREACH r IN ARRAY ARRAY['authenticated','service_role'] LOOP
  EXECUTE format('SET LOCAL ROLE %I',r);
  BEGIN INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key,is_current_stock_alias) VALUES (2663,'Fx Retired Insert','tally','mapped','consumable','fx retired insert',false); RAISE EXCEPTION 'INSERT-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('app.ind_alias_reactivation','approved',true); PERFORM set_config('app.ind_alias_change_reason','spoofed by an API caller',true);
  BEGIN INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key,is_current_stock_alias) VALUES (2663,'Fx Retired Insert','tally','mapped','consumable','fx retired insert',false); RAISE EXCEPTION 'INSERT-NOT-REFUSED'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('app.ind_alias_reactivation','',true); PERFORM set_config('app.ind_alias_change_reason','',true);
  RESET ROLE;
 END LOOP;
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE alias_key='fx retired insert'),'refused retired inserts created nothing');
 SET LOCAL ROLE authenticated;
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key) VALUES (2663,'Fx Default Insert','tally','mapped','consumable','fx default insert');
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key,is_current_stock_alias) VALUES (2663,'Fx True Insert','tally','mapped','consumable','fx true insert',true);
 RESET ROLE;
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE alias_key IN ('fx default insert','fx true insert') AND is_current_stock_alias)<>2,'default and explicit true inserts are ordinary');
 DELETE FROM public.inv_stock_item_alias WHERE alias_key IN ('fx default insert','fx true insert');
 BEGIN PERFORM set_config('app.ind_alias_reactivation','approved',true);
  INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key,is_current_stock_alias) VALUES (2663,'Fx Retired Insert','tally','mapped','consumable','fx retired insert',false); RAISE EXCEPTION 'NOT-REFUSED';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('app.ind_alias_reactivation','approved',true); PERFORM set_config('app.ind_alias_change_reason','owner-approved insert of a retired name',true);
 INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key,is_current_stock_alias) VALUES (2663,'Fx Retired Insert','tally','mapped','consumable','fx retired insert',false);
 DELETE FROM public.inv_stock_item_alias WHERE alias_key='fx retired insert';
 PERFORM set_config('app.ind_alias_reactivation','',true); PERFORM set_config('app.ind_alias_change_reason','',true);
 RAISE NOTICE 'OK A2 retired aliases: spoofed approval, delete, truncate and re-point refused for API roles; only an authorised role with approval and reason may change them; unrelated rows unaffected';
END $$;
-- an old name that reappears in the current source withholds the item (positive, null or conflicting), a zero does not
INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state) VALUES (pg_temp.today(),'Note Book School Size',4,'INDIRECT MATERIALS AND UTILITIES','REPORTED');
DO $$ DECLARE d jsonb; BEGIN
 PERFORM pg_temp.fail_if(pg_temp.stock(2674) IS NOT NULL,'a positive retired-name row withholds the item (never summed: 11+4, never ignored)');
 PERFORM pg_temp.fail_if(pg_temp.stock(2673)<>10,'other items unaffected');
 PERFORM pg_temp.fail_if(pg_temp.core(2674)->>'gate'<>'STOCK_MAPPING_REVIEW','core gates the withheld item');
 d:=periodic_private.exception_diagnostics_v1(false);
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d->'groups') g, jsonb_array_elements(g->'items') i WHERE g->>'code'='IND_RETIRED_NAME_REAPPEARED' AND (i->>'stock_item_id')::bigint=2674 AND i->>'source_name'='Note Book School Size'),'on-screen diagnostic names the re-appearing retired name');
 PERFORM pg_temp.fail_if(d->>'audience'<>'ON_SCREEN_ONLY' OR (d->>'include_in_documents')::boolean,'diagnostics stay on screen');
 RAISE NOTICE 'OK A3 a retired name that reappears with stock withholds the item and is shown on screen';
END $$;
UPDATE public.tally_ind_stock_snapshot SET qty_value=0 WHERE tally_item_name='Note Book School Size';
DO $$ BEGIN PERFORM pg_temp.fail_if(pg_temp.stock(2674)<>11,'a zero retired-name row does not withhold the item'); END $$;
DELETE FROM public.tally_ind_stock_snapshot WHERE tally_item_name='Note Book School Size';
-- conflicting duplicate quantities under one normalized identity are a review, never a sum; a missing active alias withholds the item
INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state) VALUES (pg_temp.today(),'fxdup',6,'INDIRECT MATERIALS AND UTILITIES','REPORTED');
DELETE FROM public.tally_ind_stock_snapshot WHERE tally_item_name='FxAddB';
DO $$ BEGIN
 PERFORM pg_temp.fail_if(pg_temp.stock(9209) IS NOT NULL,'duplicate normalized identity (FxDup/fxdup) is not summed');
 PERFORM pg_temp.fail_if(pg_temp.stock(9210) IS NOT NULL,'missing one of two current aliases withholds the item');
 RAISE NOTICE 'OK A4 duplicate normalized identities and a missing current alias are reviews, never partial sums';
END $$;
DELETE FROM public.tally_ind_stock_snapshot WHERE tally_item_name='fxdup';
INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state) VALUES (pg_temp.today(),'FxAddB',4,'INDIRECT MATERIALS AND UTILITIES','REPORTED');

-- ================= B. normalized evidence ================================================================================================================================
DO $$ DECLARE r record; BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=2806)<>8,'case-variant consumption resolves (8 months)');
 PERFORM pg_temp.fail_if((SELECT sum(consumable_out_qty) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=2806)<>16,'case-variant quantity');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=2663)<>8,'A5 consumption now mapped');
 -- history under a retired name still counts (months 10 and 11 of the Stapler item), the 12-month rule is unaffected by it
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=2681)<>10,'retired-name months resolve historically');
 -- overlap of a retired and a current name in one month is a review, never double counted
 PERFORM pg_temp.fail_if((SELECT review FROM app_private.v_ind_item_month_evidence WHERE item_id=2685 AND month_start_date=pg_temp.m(3))<>'ALIAS_OVERLAP','retired + current name in the same month is an overlap review');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=2685 AND month_start_date=pg_temp.m(3)),'the overlapping month is not summed');
 -- duplicate normalized observation (FxDup/fxdup) and partial additive aliases (FxAddA/FxAddB) are reviews
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.v_ind_item_month_evidence WHERE item_id=9209 AND review='DUPLICATE_IDENTITY')<>8,'duplicate normalized observation is a review in all 8 months');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9209)<>0,'duplicates are not summed');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.v_ind_item_month_evidence WHERE item_id=9210 AND review='PARTIAL_ALIASES')<>4,'partial alias months 5..8');
 PERFORM pg_temp.fail_if((SELECT consumable_out_qty FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9210 AND month_start_date=pg_temp.m(1))<>15,'both additive aliases summed in a complete month');
 -- units: Nos vs Pkt is a mismatch, never summed; matching spelling (Kg.) is canonical
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.v_ind_item_month_evidence WHERE item_id=9208 AND review='UOM_MISMATCH')<>2 OR (SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9208)<>6,'unit mismatch (Pkt for a Nos item) is a review and is never summed');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.v_ind_item_month_evidence WHERE item_id=2806 AND review IS NOT NULL)<>0,'Kg. maps to Kg');
 -- placeholders, unreported months and observed zeros
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9201)<>8,'placeholder/unreported months are not consumption (9201 has 8 observed months)');
 PERFORM pg_temp.fail_if((SELECT sum(consumable_out_qty) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9201)<>80,'placeholder 999 not summed');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9205 AND consumable_out_qty=0)<>2,'observed zeros are observations');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0)) WHERE item_id=9205 AND month_start=pg_temp.m(2)),'an observed zero counts as a covered month');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0)) WHERE item_id=9201 AND month_start IN (pg_temp.m(9),pg_temp.m(10))),'placeholder and unreported months are not covered');
 -- coverage and quantity come from ONE aggregation: they can never disagree
 PERFORM pg_temp.fail_if(EXISTS (SELECT item_id,month_start FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0)) EXCEPT SELECT inv_stock_item_id,month_start_date FROM public.v_item_consumption_ind_monthly)
   OR EXISTS (SELECT inv_stock_item_id,month_start_date FROM public.v_item_consumption_ind_monthly WHERE month_start_date>=pg_temp.m(12) AND month_start_date<pg_temp.m(0) EXCEPT SELECT item_id,month_start FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0))),'quantity view and coverage function agree exactly');
 -- raw-to-mapped reconciliation per source name and month, and per item and month (every raw OBSERVED row is either mapped-and-summed or in a named review)
 PERFORM pg_temp.fail_if(EXISTS (
   SELECT 1 FROM (SELECT public.normalise_alias_key(t.tally_item_name) k,t.month_start_date m,sum(t.out_qty_value) q FROM public.tally_ind_monthly_consumption t
                  WHERE t.observation_state='OBSERVED' AND t.tally_item_name IN ('Bleaching powder','FxF12','Copier Paper - A5 (80 GSM)') GROUP BY 1,2) raw
   LEFT JOIN (SELECT public.normalise_alias_key(a.tally_item_name) k,v.month_start_date m,v.consumable_out_qty q FROM public.v_item_consumption_ind_monthly v
              JOIN public.inv_stock_item_alias a ON a.inv_stock_item_id=v.inv_stock_item_id AND a.is_current_stock_alias AND a.source_kind='consumable') mp USING (k,m)
   WHERE raw.q IS DISTINCT FROM mp.q),'raw OBSERVED quantity equals mapped quantity per source name and month');
 RAISE NOTICE 'OK B1 normalized case/group join, retired-name history, overlap, duplicate, partial-alias, unit, placeholder and zero rules; one aggregation';
END $$;
-- the replaced views keep their columns, options, owners and grants (the migration itself aborts on any drift; asserted here from the outside)
DO $$ BEGIN
 PERFORM pg_temp.fail_if(EXISTS (SELECT k,n,v FROM f_pre WHERE k='col' EXCEPT SELECT 'col',c.relname||'.'||a.attname,format_type(a.atttypid,a.atttypmod) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    WHERE a.attnum>0 AND NOT a.attisdropped AND c.relname IN ('v_stock_current_by_item','v_item_consumption_ind_monthly','v_item_consumption_monthly_by_item')),'view columns unchanged');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM f_pre p JOIN f_post q USING (k,n) WHERE k='view' AND split_part(p.v,'|',1)=split_part(q.v,'|',1))<>(SELECT count(*) FROM f_pre p JOIN f_post q USING (k,n) WHERE k='view' AND n NOT IN ('v_stock_current_by_item','v_item_consumption_ind_monthly')),'only the two views changed');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM f_pre p JOIN f_post q USING (k,n) WHERE k IN ('view','fn') AND substr(p.v,34)<>substr(q.v,34)),'owner, ACL, options, security mode and volatility of every pre-existing object unchanged');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM f_post q WHERE k='fn' AND NOT EXISTS (SELECT 1 FROM f_pre p WHERE p.k=q.k AND p.n=q.n) AND n NOT IN ('app_private.ind_fy_close_readiness_v1(date)','app_private.inv_alias_lifecycle_guard_v1()','app_private.ind_source_uom_v1(bigint,text)')),'no other new function');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM f_pre p JOIN f_post q USING (k,n) WHERE k='fn' AND p.v<>q.v AND n NOT IN ('app_private.ind_history_months_v1(date,date)','app_private.ind_requirement_core_v1(date,date,text,boolean)','periodic_private.ind_priority_v1(boolean)','periodic_private.exception_diagnostics_v1(boolean)')),'only the four named functions changed');
 PERFORM pg_temp.fail_if(md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8','planner definition unchanged');
 PERFORM pg_temp.fail_if(md5(pg_get_functiondef('public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean)'::regprocedure))<>'f6e182185c7e0352b55355637cff2001','enqueuer unchanged');
 PERFORM pg_temp.fail_if(md5(pg_get_functiondef('app_private.ind_enqueue_closed_months_v1()'::regprocedure))<>'672ad87cb92ddbc8dd80f8657d7c6af6','job 86 function unchanged');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM cron.job WHERE jobname='ind_monthly_consumption_closed_months_daily')<>1,'job 86 still scheduled');
 PERFORM pg_temp.fail_if(has_table_privilege('anon','app_private.v_ind_item_month_evidence','SELECT') OR NOT has_table_privilege('authenticated','app_private.v_ind_item_month_evidence','SELECT'),'evidence view grants');
 PERFORM pg_temp.fail_if(has_function_privilege('anon','app_private.ind_fy_close_readiness_v1(date)','EXECUTE'),'readiness function not callable by anon');
 PERFORM pg_temp.fail_if((SELECT prosecdef FROM pg_proc WHERE oid='public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure) IS NULL,'planner present');
 RAISE NOTICE 'OK B2 columns, owners, ACLs, options and security modes unchanged; planner, enqueuer and job 86 untouched';
END $$;

-- ================= B3. the review's evidence rules: unknown quantities, units, one valid item-month set ==========================================================================
SELECT pg_temp.fx_item(9217,'FxMulti',9002,NULL,false), pg_temp.fx_item(9218,'FxBlank',9002,NULL,false), pg_temp.fx_item(9219,'FxStockUom',9002,NULL,false),
       pg_temp.fx_item(9220,'FxStockZero',9002,NULL,false), pg_temp.fx_item(9221,'FxStockBlank',9002,NULL,false), pg_temp.fx_item(9222,'FxKinds',9002,NULL,false);
INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key) VALUES
 (9217,'FxMultiA','tally','mapped','consumable','fxmultia'),(9217,'FxMultiB','tally','mapped','consumable','fxmultib'),(9218,'FxBlank','tally','mapped','consumable','fxblank'),
 (9219,'FxStockUom','tally','mapped','consumable','fxstockuom'),(9220,'FxStockZero','tally','mapped','consumable','fxstockzero'),(9221,'FxStockBlank','tally','mapped','consumable','fxstockblank'),
 (9222,'FxKinds','tally','mapped','consumable','fxkinds'),(9222,'FxKindsFuel','tally','mapped','fuel','fxkindsfuel');
CREATE FUNCTION pg_temp.raw_obs(p_name text, p_k int, p_qty numeric, p_uom text, p_prov text DEFAULT 'PUBLICATION_V1', p_grp text DEFAULT 'INDIRECT MATERIALS AND UTILITIES') RETURNS void LANGUAGE sql AS $$
 INSERT INTO public.tally_ind_monthly_consumption(fy_start_date,month_start_date,month_label,tally_item_name,source_group,observation_state,observed_at,qty_state,out_qty_value,uom_text,provenance,company)
 VALUES (pg_temp.fy(pg_temp.m(p_k)),pg_temp.m(p_k),to_char(pg_temp.m(p_k),'Mon YYYY'),p_name,p_grp,'OBSERVED',((pg_temp.m(p_k)+interval '1 month'+interval '2 days')::timestamp AT TIME ZONE 'Asia/Kolkata'),
         CASE WHEN p_qty IS NULL THEN 'NOT_REPORTED' WHEN p_qty=0 THEN 'NO_MOVEMENT_LISTED' ELSE 'REPORTED' END,p_qty,p_uom,p_prov,pg_temp.co(pg_temp.m(p_k))) $$;
SELECT pg_temp.raw_obs('FxMultiA',1,2,'Nos'), pg_temp.raw_obs('FxMultiB',1,3,'Nos'),     -- both names, both known: summed (5)
       pg_temp.raw_obs('FxMultiA',2,2,'Nos'), pg_temp.raw_obs('FxMultiB',2,NULL,'Nos'), -- one name unknown: the month is a review, never a partial sum
       pg_temp.raw_obs('FxBlank',1,4,NULL),                                              -- governed row, non-zero, blank unit: review
       pg_temp.raw_obs('FxBlank',2,0,NULL),                                              -- listed zero with blank unit: preserved
       pg_temp.raw_obs('FxBlank',3,4,NULL,'LEGACY_FY_IMPORT'),                           -- reviewed legacy evidence is preserved
       pg_temp.raw_obs('FxKinds',1,5,'Nos'), pg_temp.raw_obs('FxKindsFuel',1,2,'Kg.','PUBLICATION_V1','FUEL'),   -- the fuel record of the same item-month has a unit conflict: the whole item-month is invalid
       pg_temp.raw_obs('FxKinds',2,5,'Nos');
SET fx.blank_uom='on';
INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state,uom_text) VALUES
 (pg_temp.today(),'FxStockUom',5,'INDIRECT MATERIALS AND UTILITIES','REPORTED','Kg.'),(pg_temp.today(),'FxStockZero',0,'INDIRECT MATERIALS AND UTILITIES','REPORTED',NULL),
 (pg_temp.today(),'FxStockBlank',5,'INDIRECT MATERIALS AND UTILITIES','REPORTED',NULL);
SET fx.blank_uom='';
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT out_qty FROM app_private.v_ind_item_month_evidence WHERE item_id=9217 AND month_start_date=pg_temp.m(1))<>5,'two known names are summed');
 PERFORM pg_temp.fail_if((SELECT review FROM app_private.v_ind_item_month_evidence WHERE item_id=9217 AND month_start_date=pg_temp.m(2))<>'QUANTITY_MISSING','one unknown name makes the month a review');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9217 AND month_start_date=pg_temp.m(2)) OR EXISTS (SELECT 1 FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0)) WHERE item_id=9217 AND month_start=pg_temp.m(2)),'the partial month is neither covered nor summed');
 PERFORM pg_temp.fail_if((SELECT review FROM app_private.v_ind_item_month_evidence WHERE item_id=9218 AND month_start_date=pg_temp.m(1))<>'UOM_MISMATCH','non-zero governed quantity with a blank unit is a review');
 PERFORM pg_temp.fail_if((SELECT review FROM app_private.v_ind_item_month_evidence WHERE item_id=9218 AND month_start_date=pg_temp.m(2)) IS NOT NULL OR (SELECT out_qty FROM app_private.v_ind_item_month_evidence WHERE item_id=9218 AND month_start_date=pg_temp.m(2))<>0,'a listed zero with a blank unit is preserved');
 PERFORM pg_temp.fail_if((SELECT review FROM app_private.v_ind_item_month_evidence WHERE item_id=9218 AND month_start_date=pg_temp.m(3)) IS NOT NULL,'reviewed legacy evidence with a blank unit is preserved');
 PERFORM pg_temp.fail_if((SELECT review FROM app_private.v_ind_item_month_evidence WHERE item_id=9222 AND source_kind='fuel' AND month_start_date=pg_temp.m(1))<>'UOM_MISMATCH','the fuel record carries the unit conflict');
 -- one valid item-month set: the conflicting item-month is excluded from coverage AND from the sum, whichever source kind carries the conflict; the clean month remains
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9222 AND month_start_date=pg_temp.m(1)) OR EXISTS (SELECT 1 FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0)) WHERE item_id=9222 AND month_start=pg_temp.m(1)),'a conflicting item-month in any source kind is excluded everywhere');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM public.v_item_consumption_ind_monthly WHERE inv_stock_item_id=9222 AND month_start_date=pg_temp.m(2)) OR NOT EXISTS (SELECT 1 FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0)) WHERE item_id=9222 AND month_start=pg_temp.m(2)),'the clean month stays in both');
 PERFORM pg_temp.fail_if(EXISTS (SELECT item_id,month_start FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0)) EXCEPT SELECT inv_stock_item_id,month_start_date FROM public.v_item_consumption_ind_monthly)
   OR EXISTS (SELECT inv_stock_item_id,month_start_date FROM public.v_item_consumption_ind_monthly WHERE month_start_date>=pg_temp.m(12) AND month_start_date<pg_temp.m(0) EXCEPT SELECT item_id,month_start FROM app_private.ind_history_months_v1(pg_temp.m(12),pg_temp.m(0))),'coverage and sum are the same set (all source kinds)');
 -- non-zero stock needs a matching stated unit; a listed zero with a blank unit is a real zero
 PERFORM pg_temp.fail_if(pg_temp.stock(9219) IS NOT NULL,'non-zero stock in a mismatched unit (Kg for a Nos item) is withheld, never converted');
 PERFORM pg_temp.fail_if(pg_temp.stock(9221) IS NOT NULL,'non-zero stock with a blank unit is withheld');
 PERFORM pg_temp.fail_if(pg_temp.stock(9220) IS DISTINCT FROM 0,'a listed zero stock with a blank unit is preserved as zero');
 -- conflict-only items are diagnosed on screen, not silently dropped
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(periodic_private.exception_diagnostics_v1(false)->'groups') g, jsonb_array_elements(g->'items') i WHERE g->>'code'='IND_CONSUMPTION_EVIDENCE_CONFLICT' AND (i->>'stock_item_id')::bigint IN (9217,9218,9222)),'conflict items are diagnosed');
 RAISE NOTICE 'OK B3 unknown quantity, unit and one-valid-set rules; zero with blank unit and reviewed legacy evidence preserved; non-zero stock unit check';
END $$;

-- ================= C. shared planning core and EI priority ==========================================================================================================
DO $$ DECLARE j jsonb; BEGIN
 -- 8 observed consecutive months: provisional, never auto, no recommendation
 j:=pg_temp.core(9201);
 PERFORM pg_temp.fail_if(j->>'forecast_state'<>'PROVISIONAL' OR j->>'gate'<>'IND_DEMAND_SOURCE_REVIEW' OR j->'recommended_qty'<>'null'::jsonb,'8 months: provisional, non-auto, no recommended quantity: '||j::text);
 PERFORM pg_temp.fail_if((j->>'provisional_forecast_qty')::numeric<>10 OR (j->>'provisional_net_requirement_qty')::numeric<>5,'8 months: forecast 80/8*1=10, net 10-5=5');
 PERFORM pg_temp.fail_if((j->>'history_basis_months')::int<>8 OR j->>'history_window_start'<>pg_temp.m(8)::text OR j->>'history_window_end'<>pg_temp.m(1)::text OR j->>'forecast_basis'<>'CONSUMPTION_PROVISIONAL','window fields');
 -- 7 months, a gap among them, all-zero, 11 months, 12 months
 PERFORM pg_temp.fail_if(pg_temp.core(9202)->>'forecast_state'<>'UNAVAILABLE' OR pg_temp.core(9202)->>'gate'<>'IND_DEMAND_SOURCE_REVIEW','7 months is not enough');
 PERFORM pg_temp.fail_if(pg_temp.core(9203)->>'forecast_state'<>'UNAVAILABLE' OR (pg_temp.core(9203)->>'history_observed_months')::int<>10,'a gap leaves a run of 4 consecutive months: unavailable although 10 months exist');
 PERFORM pg_temp.fail_if(pg_temp.core(9206) IS NOT NULL,'all-zero consumption without a plan creates no demand row');
 j:=pg_temp.core(9207);
 PERFORM pg_temp.fail_if(j->>'forecast_state'<>'PROVISIONAL' OR (j->>'history_basis_months')::int<>11 OR (j->>'provisional_forecast_qty')::numeric<>10,'11 months: provisional, average of 11');
 j:=pg_temp.core(9204);
 PERFORM pg_temp.fail_if(j->>'forecast_state'<>'COMPLETE' OR j->>'forecast_basis'<>'CONSUMPTION_12_MONTHS' OR j->>'gate'<>'AUTO_ELIGIBLE' OR (j->>'recommended_qty')::numeric<>5 OR j->'provisional_forecast_qty'<>'null'::jsonb,'12 months: complete, divides by 12, auto path unchanged: '||j::text);
 -- observed zeros count in the average (8 months: 6x12 + 2 zeros = 72/8 = 9), absent months never do
 j:=pg_temp.core(9205);
 PERFORM pg_temp.fail_if(j->>'forecast_state'<>'PROVISIONAL' OR (j->>'provisional_forecast_qty')::numeric<>9,'zeros count: 72/8=9: '||j::text);
 -- unit mismatch, negative stock, missing stock: no provisional forecast, the review gate stays
 PERFORM pg_temp.fail_if(pg_temp.core(9208)->>'gate'<>'UOM_REVIEW' OR pg_temp.core(9208)->>'forecast_state'<>'UNAVAILABLE','unit mismatch is a UOM review');
 PERFORM pg_temp.fail_if(pg_temp.core(9214)->>'gate'<>'NEGATIVE_STOCK_REVIEW' OR pg_temp.core(9214)->>'forecast_state'<>'UNAVAILABLE','negative stock: no provisional forecast');
 PERFORM pg_temp.fail_if(pg_temp.core(9215)->>'gate'<>'STOCK_MAPPING_REVIEW' OR pg_temp.core(9215)->>'forecast_state'<>'UNAVAILABLE','missing stock: no provisional forecast');
 PERFORM pg_temp.fail_if(pg_temp.core(9209) IS NOT NULL OR pg_temp.core(9211) IS NOT NULL,'duplicate-only and no-history items create no demand row');
 PERFORM pg_temp.fail_if(pg_temp.core(9210)->>'forecast_state'<>'UNAVAILABLE','partial additive aliases leave a run of 4: unavailable');
 -- outstanding approved indent and MOQ stay in the existing net chain; the provisional net is after stock and indent, still no recommendation
 j:=pg_temp.core(9213);
 PERFORM pg_temp.fail_if(j->>'forecast_state'<>'PROVISIONAL' OR (j->>'provisional_net_requirement_qty')::numeric<>12 OR j->'recommended_qty'<>'null'::jsonb OR (j->>'moq_qty')::numeric<>7,'provisional net 20-5-3=12, MOQ carried, no recommendation: '||j::text);
 -- a complete operator plan stays authoritative; incomplete (8-month) history creates no extra approved quantity
 j:=pg_temp.core(9212);
 PERFORM pg_temp.fail_if(j->>'forecast_basis'<>'OPERATOR_PLAN' OR j->>'forecast_state'<>'COMPLETE' OR j->>'gate'<>'AUTO_ELIGIBLE' OR (j->>'recommended_qty')::numeric<>25,'plan 30-5=25 only, the 8-month history of 300/month adds nothing: '||j::text);
 -- the six production items under the corrected identities: provisional
 PERFORM pg_temp.fail_if((SELECT count(*) FROM (VALUES (2673),(2674),(2681),(2685),(2803),(2813),(2663),(2806)) v(i) WHERE pg_temp.core(i)->>'forecast_state'='PROVISIONAL')<>7 OR pg_temp.core(2685)->>'forecast_state'<>'UNAVAILABLE','seven of the eight production items are provisional; 2685 has an overlap month and stays unavailable: '||(SELECT string_agg(i||':'||(pg_temp.core(i)->>'forecast_state')||'/'||(pg_temp.core(i)->>'gate'),', ') FROM (VALUES (2673),(2674),(2681),(2685),(2803),(2813),(2663),(2806)) v(i)));
 RAISE NOTICE 'OK C1 core: COMPLETE / PROVISIONAL / UNAVAILABLE for 7/8/11/12 months, gap, zeros, unit, stock, indent, MOQ and plan';
END $$;
DO $$ DECLARE p jsonb; n_est int; n_prov int; ids bigint[]; BEGIN
 p:=periodic_private.ind_priority_v1(true);
 PERFORM pg_temp.fail_if(p->>'contract'<>'IND_REQUIREMENT_PRIORITY_V1' OR p->>'state'<>'MIXED' OR p->>'evidence'<>'MIXED','priority contract, state and evidence (mixed evidence is never reported as established): '||left(p::text,300));
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM generate_series(1,1) WHERE (pg_temp.core(9201)->>'usage_12m') IS NOT NULL OR (pg_temp.core(9201)->>'period_consumption') IS NOT NULL OR (pg_temp.core(9201)->>'stock_netted_consumption') IS NOT NULL OR (pg_temp.core(9201)->>'net_after_indent') IS NOT NULL OR (pg_temp.core(9201)->>'provisional_forecast_qty') IS NULL),'a provisional row carries no diluted sum/12 legacy demand or net');
 SELECT count(*) FILTER (WHERE i->>'evidence_state'='ESTABLISHED'),count(*) FILTER (WHERE i->>'evidence_state'='PROVISIONAL') INTO n_est,n_prov FROM jsonb_array_elements(p->'items') i;
 PERFORM pg_temp.fail_if(n_prov=0 OR n_est=0,'both established and provisional rows are ranked');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM jsonb_array_elements(p->'items') i WHERE i->>'evidence_state'='PROVISIONAL' AND (i->'recommended_qty'<>'null'::jsonb OR i->>'basis_text' NOT LIKE 'Based on % months of recorded consumption')),'provisional rows: explicit basis text, no recommended quantity');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'items') i WHERE (i->>'stock_item_id')::bigint=9201 AND i->>'basis_text'='Based on 8 months of recorded consumption'),'example basis text for 8 months');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'items') i WHERE (i->>'stock_item_id')::bigint=9204 AND i->>'evidence_state'='ESTABLISHED' AND (i->>'recommended_qty')::numeric=5),'established rows keep their recommendation');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM jsonb_array_elements(p->'items') i WHERE (i->>'stock_item_id')::bigint IN (9202,9203,9208,9214,9215,9209,9210,9211,9206)),'unavailable items are never ranked');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'items') i WHERE (i->>'stock_item_id')::bigint=9212 AND (i->>'demand_qty')::numeric=30),'plan-complete row: demand is the plan, not the 8-month history');
 -- one deterministic ranking by cover, honest counts
 SELECT array_agg((i->>'stock_item_id')::bigint ORDER BY (i->>'rank')::int) INTO ids FROM jsonb_array_elements(p->'items') i;
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM (SELECT (i->>'cover_ratio')::numeric c,(i->>'rank')::int r,lag((i->>'cover_ratio')::numeric) OVER (ORDER BY (i->>'rank')::int) pc FROM jsonb_array_elements(p->'items') i) q WHERE pc>c),'ranked by ascending cover');
 PERFORM pg_temp.fail_if((p->>'ranked_items')::int<>jsonb_array_length(p->'items') OR (p->>'assessed_items')::int<(p->>'ranked_items')::int OR (p->>'provisional_items')::int<n_prov,'assessed/ranked/provisional counts are truthful');
 PERFORM pg_temp.fail_if((p->>'partial_coverage')::boolean IS NOT TRUE,'partial coverage reported (reviewed items exist)');
 PERFORM pg_temp.fail_if(periodic_private.ind_priority_v1(true)<>p,'deterministic');
 RAISE NOTICE 'OK C2 EI priority: established + explicitly provisional rows in one deterministic ranking, no recommendation on provisional rows';
END $$;
-- PEC reads the same evidence: provisional rows are non-auto in the public planner document, with no recommended quantity
DO $$ DECLARE m date:=pg_temp.m(0); BEGIN
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item=9201 AND gate='IND_DEMAND_SOURCE_REVIEW'),'PEC shows the provisional item as a non-auto review');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item=9204 AND gate='AUTO_ELIGIBLE'),'PEC auto path for the complete item unchanged');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_temp.gates(public.proc_pec_s5_review_plan(m,m,5,'normal','hybrid',true)) WHERE item=2663 AND gate<>'STOCK_MAPPING_REVIEW'),'PEC sees the corrected A5 stock identity');
 RAISE NOTICE 'OK C3 PEC and EI read the same shared core: provisional rows are never an auto purchase';
END $$;
-- on-screen diagnostics: item-level missing months, evidence conflicts; roles
DO $$ DECLARE d jsonb; BEGIN
 d:=periodic_private.exception_diagnostics_v1(false);
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d->'groups') g, jsonb_array_elements(g->'items') i WHERE g->>'code'='IND_IND_DEMAND_SOURCE_REVIEW' AND (i->>'stock_item_id')::bigint=9202
     AND jsonb_array_length(i->'missing_months')=5 AND i->>'forecast_state'='UNAVAILABLE'),'item-level missing months (7 observed of 12 -> 5 missing)');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d->'groups') g, jsonb_array_elements(g->'items') i WHERE g->>'code'='IND_CONSUMPTION_EVIDENCE_CONFLICT' AND (i->>'stock_item_id')::bigint IN (9208) ),'unit conflict listed');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d->'groups') g, jsonb_array_elements(g->'items') i WHERE g->>'code'='IND_CONSUMPTION_EVIDENCE_CONFLICT' AND (i->>'stock_item_id')::bigint=9209),'duplicate identity conflict listed');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM jsonb_array_elements(d->'groups') g WHERE g->>'code'='IND_FY_CLOSE_PENDING'),'the inaccessible earlier financial year raises no pending-close diagnostic');
 PERFORM pg_temp.fail_if(d::text ~* 'password|secret|token',  'no secret material');
 RAISE NOTICE 'OK C4 on-screen diagnostics: missing months per item, evidence conflicts, FY close';
END $$;
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM app_private.v_ind_item_month_evidence)=0,'authenticated can read the evidence view');
 r:=public.ei_periodic_report_section_v1('daily',current_date-1,'material_shortages',50,0);
 PERFORM pg_temp.fail_if(r#>>'{data,ind_requirement_priority,contract}'<>'IND_REQUIREMENT_PRIORITY_V1','EI section as authenticated carries the priority');
 PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r#>'{data,ind_requirement_priority,items}') i WHERE i->>'evidence_state'='PROVISIONAL'),'provisional rows reach the report section');
 PERFORM pg_temp.fail_if(app_private.ind_fy_close_readiness_v1(date '2027-04-01')->>'contract'<>'IND_FY_CLOSE_READINESS_V1','readiness as authenticated');
 RAISE NOTICE 'OK C5 authenticated path: evidence view, EI section, readiness';
END $$;
RESET ROLE;

-- ================= D. financial-year close (injected clock) ===============================================================================================================
CREATE FUNCTION pg_temp.expected_names() RETURNS SETOF text LANGUAGE sql STABLE AS $$
 WITH latest AS (SELECT s.source_group,max(s.as_of_date) d FROM public.tally_ind_stock_snapshot s GROUP BY 1)
 SELECT DISTINCT s.tally_item_name FROM public.tally_ind_stock_snapshot s JOIN latest l ON l.source_group=s.source_group AND l.d=s.as_of_date $$;
CREATE FUNCTION pg_temp.march_obs(p_name text, p_month date, p_company text DEFAULT NULL, p_uom text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
 INSERT INTO public.tally_ind_monthly_consumption(fy_start_date,month_start_date,month_label,tally_item_name,source_group,observation_state,observed_at,qty_state,out_qty_value,uom_text,provenance,company)
 SELECT pg_temp.fy(p_month),p_month,to_char(p_month,'Mon YYYY'),p_name,coalesce((SELECT source_group FROM public.tally_ind_stock_snapshot WHERE tally_item_name=p_name ORDER BY as_of_date DESC LIMIT 1),'INDIRECT MATERIALS AND UTILITIES'),
        'OBSERVED',((p_month+interval '1 month'+interval '2 days')::timestamp AT TIME ZONE 'Asia/Kolkata'),'REPORTED',1,
        coalesce(p_uom,(SELECT u.code FROM public.inv_stock_item_alias a JOIN public.inv_stock_item i ON i.id=a.inv_stock_item_id JOIN public.inv_uom u ON u.id=i.default_uom_id
                        WHERE a.alias_key=public.normalise_alias_key(p_name) AND a.source_system='tally' ORDER BY a.id LIMIT 1),'Nos'),'PUBLICATION_V1',coalesce(p_company,pg_temp.co(p_month))
 ON CONFLICT DO NOTHING $$;
DO $$ DECLARE wrong_nm text; r jsonb; n_items int; v_fyr date:=app_private.ind_fy_start_v1(pg_temp.today()); a1 date; a0 date; c date; co text; y int;
BEGIN
 -- the injected clock is one financial year ahead of the real one, so no real observation can exist for its March
 a1:=(v_fyr+interval '12 months')::date; a0:=a1-1; c:=(a1-interval '1 month')::date; y:=extract(year FROM v_fyr)::int; co:=format('SASV %s-%s',y,y+1);
 -- 31 March: the new March has not closed; the evaluated month is the previous year's, never a fabricated March
 r:=app_private.ind_fy_close_readiness_v1(a0);
 PERFORM pg_temp.fail_if(r->>'close_month'<>(c-interval '12 months')::date::text OR r->>'closed_on'<>v_fyr::text OR r->>'next_close_due_on'<>a1::text OR r->>'next_close_month'<>c::text,'31 March: this March is not yet closed: '||r::text);
 PERFORM pg_temp.fail_if(r->>'state'<>'NOT_ASSESSABLE','a year with no roster snapshot at its close is not assessable: '||r::text);
 r:=app_private.ind_fy_close_readiness_v1((a1+interval '12 months')::date);
 PERFORM pg_temp.fail_if(r->>'state'<>'NOT_ASSESSABLE' OR (r->>'fy_acquired')::boolean OR r->>'reason' NOT LIKE 'FY_NOT_ACQUIRED%','a financial year never acquired under its company is a historical gap and never a pending close: '||r::text);
 -- 1 April: March has closed; the old company is required and unverified
 r:=app_private.ind_fy_close_readiness_v1(a1);
 PERFORM pg_temp.fail_if(r->>'close_month'<>c::text OR r->>'company_required'<>co OR r->>'financial_year_closing'<>y||'-'||(y+1) OR r->>'company_reachability'<>'UNVERIFIED' OR r->>'state'<>'FY_CLOSE_PENDING','1 April: pending, exact company: '||r::text);
 n_items:=(r->>'expected_items')::int;
 PERFORM pg_temp.fail_if(n_items<10 OR (r->>'missing_items')::int<>n_items,'nothing observed for the new March: every expected item missing');
 -- incomplete March: half of the expected items observed
 PERFORM pg_temp.march_obs(q.n,c) FROM (SELECT e.n FROM pg_temp.expected_names() e(n) ORDER BY 1 LIMIT n_items/2) q;
 r:=app_private.ind_fy_close_readiness_v1(a1);
 PERFORM pg_temp.fail_if(r->>'state'<>'FY_CLOSE_PENDING' OR (r->>'observed_items')::int<>n_items/2 OR (r->>'missing_items')::int<>n_items-n_items/2,'incomplete March stays pending with the exact missing count: '||r::text);
 -- a wrong company, a unit conflict and an unusable quantity are conflicts, not observations
 SELECT e.n INTO wrong_nm FROM pg_temp.expected_names() e(n) WHERE NOT EXISTS (SELECT 1 FROM public.tally_ind_monthly_consumption m WHERE m.tally_item_name=e.n AND m.month_start_date=c) ORDER BY 1 LIMIT 1;
 PERFORM pg_temp.march_obs(wrong_nm,c,'SASV 2025-2026');
 r:=app_private.ind_fy_close_readiness_v1(a1);
 PERFORM pg_temp.fail_if((r->>'conflict_items')::int<>1 OR (r->>'observed_items')::int<>n_items/2 OR r->>'state'<>'FY_CLOSE_PENDING','wrong-company March row is a conflict, not an observation: '||r::text);
 DELETE FROM public.tally_ind_monthly_consumption WHERE tally_item_name=wrong_nm AND month_start_date=c;
 -- a snapshot taken exactly on 1 April is the NEW year's roster: it never changes the closed year's readiness
 DECLARE r0 jsonb:=app_private.ind_fy_close_readiness_v1(a1); BEGIN
  INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state,uom_text) VALUES (a1,'Fx April First New Name',1,'INDIRECT MATERIALS AND UTILITIES','REPORTED','Nos');
  r:=app_private.ind_fy_close_readiness_v1(a1);
  PERFORM pg_temp.fail_if(r IS DISTINCT FROM r0,'an exact 1 April snapshot does not change the close: '||r::text||' vs '||r0::text);
  DELETE FROM public.tally_ind_stock_snapshot WHERE tally_item_name='Fx April First New Name';
 END;
 -- both group rosters are required: a missing fuel (or consumables) roster inside the closing year is not assessable, never silently smaller
 BEGIN
  BEGIN
   DELETE FROM public.tally_ind_stock_snapshot WHERE source_group='FUEL' AND as_of_date<a1 AND as_of_date>=v_fyr;
   r:=app_private.ind_fy_close_readiness_v1(a1);
   PERFORM pg_temp.fail_if(r->>'state'<>'NOT_ASSESSABLE' OR r->>'reason' NOT LIKE 'ROSTER_GROUP_MISSING%','a missing fuel roster is not assessable: '||r::text);
   RAISE EXCEPTION 'undo-fuel-delete';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'undo-fuel-delete' THEN RAISE; END IF; END;
  BEGIN
   DELETE FROM public.tally_ind_stock_snapshot WHERE source_group<>'FUEL' AND as_of_date<a1 AND as_of_date>=v_fyr;
   r:=app_private.ind_fy_close_readiness_v1(a1);
   PERFORM pg_temp.fail_if(r->>'state'<>'NOT_ASSESSABLE' OR r->>'reason' NOT LIKE 'ROSTER_GROUP_MISSING%','a missing consumables roster is not assessable: '||r::text);
   RAISE EXCEPTION 'undo-cons-delete';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'undo-cons-delete' THEN RAISE; END IF; END;
 END;
 PERFORM pg_temp.fail_if((app_private.ind_fy_close_readiness_v1(a1)->>'expected_items')::int<>n_items,'the rosters are back after the undone deletions');
 -- a roster change after the close does not alter the closed year's status
 INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state,uom_text) VALUES (a1+3,'Fx Added After Close',1,'INDIRECT MATERIALS AND UTILITIES','REPORTED','Nos');
 r:=app_private.ind_fy_close_readiness_v1(a1);
 PERFORM pg_temp.fail_if((r->>'expected_items')::int<>n_items,'a roster change in the new year does not alter the closed year: '||r::text);
 DELETE FROM public.tally_ind_stock_snapshot WHERE tally_item_name='Fx Added After Close';
 -- another month never completes the year
 PERFORM pg_temp.march_obs(e.n,(c-interval '1 month')::date) FROM pg_temp.expected_names() e(n);
 PERFORM pg_temp.fail_if((app_private.ind_fy_close_readiness_v1(a1)->>'observed_items')::int<>n_items/2,'February does not complete March');
 -- complete March: ready
 PERFORM pg_temp.march_obs(e.n,c) FROM pg_temp.expected_names() e(n) WHERE NOT EXISTS (SELECT 1 FROM public.tally_ind_monthly_consumption m WHERE m.tally_item_name=e.n AND m.month_start_date=c);
 r:=app_private.ind_fy_close_readiness_v1(a1);
 PERFORM pg_temp.fail_if(r->>'state'<>'READY' OR (r->>'missing_items')::int<>0,'complete March is ready: '||r::text);
 PERFORM pg_temp.fail_if(app_private.ind_fy_close_readiness_v1((a1+interval '45 days')::date)->>'close_month'<>c::text,'mid-year the close month stays the last March');
 RAISE NOTICE 'OK D1 FY close readiness with an injected clock: 31 March, 1 April, incomplete, wrong month, complete';
END $$;
-- the real-clock path: the previous financial year's March through the EXISTING bounded enqueuer with the exact company (the approved, reachable case)
DO $$ DECLARE v_apr date:=app_private.ind_fy_start_v1(pg_temp.today()); v_close date; v_to date; v_pco text; v_wco text; n_jobs0 int; n int; r jsonb; r1 jsonb; names text[];
BEGIN
 v_close:=(v_apr-interval '1 month')::date; v_to:=(v_close+interval '1 month - 1 day')::date;
 v_pco:=format('SASV %s-%s',extract(year FROM v_apr)::int-1,extract(year FROM v_apr)::int); v_wco:=format('SASV %s-%s',extract(year FROM v_apr)::int,extract(year FROM v_apr)::int+1);
 r1:=app_private.ind_fy_close_readiness_v1(v_apr);
 PERFORM pg_temp.fail_if(r1->>'close_month'<>v_close::text OR r1->>'company_required'<>v_pco OR r1->>'state'<>'NOT_ASSESSABLE' OR r1->>'owner_confirmation_required'<>'true','readiness names the exact company and month; the inaccessible earlier year is not a pending close: '||r1::text);
 PERFORM pg_temp.fail_if(r1->>'company_required' !~ '^SASV [0-9]{4}-[0-9]{4}$','the required company is an exact name');
 SELECT count(*) INTO n_jobs0 FROM public.etl_jobs;
 -- dry run: 10 at most, nothing queued
 SELECT count(*) FILTER (WHERE action='WOULD_ENQUEUE') INTO n FROM public.enqueue_ind_monthly_jobs(v_close,v_to,v_pco,NULL,10,false,true);
 PERFORM pg_temp.fail_if(n<>10 OR (SELECT count(*) FROM public.etl_jobs)<>n_jobs0,'dry run: exactly 10, no job');
 -- wrong financial-year company and an unbounded call are refused
 PERFORM pg_temp.expect_fail(format($q$SELECT * FROM public.enqueue_ind_monthly_jobs(%L,%L,%L,NULL,10,false,false)$q$,v_close,v_to,v_wco),'IND_ENQUEUE_COMPANY_FY');
 PERFORM pg_temp.expect_fail(format($q$SELECT * FROM public.enqueue_ind_monthly_jobs(%L,%L,%L,NULL,11,false,false)$q$,v_close,v_to,v_pco),'IND_ENQUEUE_BOUND');
 PERFORM pg_temp.expect_fail(format($q$SELECT * FROM public.enqueue_ind_monthly_jobs(%L,%L,%L,ARRAY['no such item'],1,false,false)$q$,v_close,v_to,v_pco),'IND_ENQUEUE_UNKNOWN_ITEM');
 -- the approved call: three items; the retry is idempotent; the readiness sees the active jobs
 SELECT array_agg(q.nm) INTO names FROM (SELECT e.nm FROM pg_temp.expected_names() e(nm) WHERE NOT EXISTS (SELECT 1 FROM public.tally_ind_monthly_consumption m WHERE m.tally_item_name=e.nm AND m.month_start_date=v_close) ORDER BY 1 LIMIT 3) q;
 SELECT count(*) FILTER (WHERE action='ENQUEUED') INTO n FROM public.enqueue_ind_monthly_jobs(v_close,v_to,v_pco,names,3,false,false);
 PERFORM pg_temp.fail_if(n<>3 OR (SELECT count(*) FROM public.etl_jobs)<>n_jobs0+6,'three items enqueued (FETCH_XML + PARSE each)');
 SELECT count(*) FILTER (WHERE action='SKIP_ALREADY_QUEUED'),count(*) FILTER (WHERE action='ENQUEUED') INTO n,n_jobs0 FROM public.enqueue_ind_monthly_jobs(v_close,v_to,v_pco,names,3,false,false);
 PERFORM pg_temp.fail_if(n<>3 OR n_jobs0<>0,'retry is idempotent');
 r:=app_private.ind_fy_close_readiness_v1(v_apr);
 PERFORM pg_temp.fail_if((r->>'active_jobs')::int<>3,'readiness reports the active jobs: '||r::text);
 -- publication completion through the governed writer lowers the missing count by one
 PERFORM set_config('test.close_item',names[1],true);
 RAISE NOTICE 'OK D2 enqueuer: exact company, bounded, dry-run, idempotent retry; wrong company refused; jobs visible in the readiness';
END $$;
DO $$ DECLARE v_apr date:=app_private.ind_fy_start_v1(pg_temp.today()); v_close date:=(app_private.ind_fy_start_v1(pg_temp.today())-interval '1 month')::date; v_to date; v_pco text; before jsonb; after jsonb; res jsonb; uomt text; nm text:=current_setting('test.close_item');
BEGIN
 v_to:=(v_close+interval '1 month - 1 day')::date; v_pco:=format('SASV %s-%s',extract(year FROM v_apr)::int-1,extract(year FROM v_apr)::int);
 -- the roster of that close: a stock snapshot of the closing year (31 March; a snapshot dated 1 April belongs to the new year)
 INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,source_group,qty_state,uom_text)
  SELECT v_apr-1,tally_item_name,qty_value,source_group,qty_state,uom_text FROM public.tally_ind_stock_snapshot WHERE as_of_date=pg_temp.today();
 before:=app_private.ind_fy_close_readiness_v1(v_apr);
 SELECT u.code INTO uomt FROM public.inv_stock_item_alias a JOIN public.inv_stock_item i ON i.id=a.inv_stock_item_id JOIN public.inv_uom u ON u.id=i.default_uom_id WHERE a.alias_key=public.normalise_alias_key(nm) AND a.source_system='tally' ORDER BY a.id LIMIT 1;
 SET LOCAL ROLE service_role;
 res:=public.ind_publish_monthly_consumption_v1(jsonb_build_object('run_id',gen_random_uuid(),'source_group',(SELECT source_group FROM public.tally_ind_stock_snapshot WHERE tally_item_name=nm ORDER BY as_of_date DESC LIMIT 1),'item_name',nm,
   'period_from',v_close,'period_to',v_to,'source_hash',pg_temp.h('fyc'||nm),'company',v_pco,'source_key','raw/ind-monthly/x/'||gen_random_uuid()||'.xml.gz','row_count',1,'source_bytes',9,
   'request_template','item_monthly_summary_request.xml','agent_version','v5.14-ind641','summary','{}'::jsonb),
   jsonb_build_array(jsonb_build_object('month_start_date',v_close,'in_qty_value',NULL,'out_qty_value',3,'qty_state','REPORTED','uom_text',uomt)));
 RESET ROLE;
 PERFORM pg_temp.fail_if(res->>'status'<>'PUBLISHED','March publication: '||res::text);
 after:=app_private.ind_fy_close_readiness_v1(v_apr);
 PERFORM pg_temp.fail_if((after->>'observed_items')::int<>(before->>'observed_items')::int+1 OR (after->>'missing_items')::int<>(before->>'missing_items')::int-1,'publication completion lowers the missing count by one');
 PERFORM pg_temp.fail_if(md5(pg_get_functiondef('app_private.ind_enqueue_closed_months_v1()'::regprocedure))<>'672ad87cb92ddbc8dd80f8657d7c6af6','job 86 still the current-FY-only function');
 -- job 86 never requests the prior financial year (its months before the FY start are skipped)
 PERFORM pg_temp.fail_if(NOT (app_private.ind_enqueue_closed_months_v1()->>'financial_year_start')::date=v_apr,'job 86 is still bounded to the current FY');
 RAISE NOTICE 'OK D3 publication completion is visible; job 86 unchanged and current-FY only';
END $$;

-- production scale on the corrected implementation (timed; ind-final-641-scale-run.sh runs it once per population in a clean database and asserts the thresholds)
\if :{?scale_post}
\set scale_phase post
\ir ind-final-641-scale.sql
\endif
\if :{?scale_only}
DO $$ BEGIN RAISE EXCEPTION 'SCALE_ONLY_DONE'; END $$;
\endif
-- the post-image fingerprints of the applied migration (they are what the rollback guard pins)
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT 'fn' k,p.oid::regprocedure::text n,md5(pg_get_functiondef(p.oid)) h FROM pg_proc p WHERE p.oid IN ('app_private.ind_history_months_v1(date,date)'::regprocedure,
   'app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure,'periodic_private.ind_priority_v1(boolean)'::regprocedure,'periodic_private.exception_diagnostics_v1(boolean)'::regprocedure,
   'app_private.ind_fy_close_readiness_v1(date)'::regprocedure,'app_private.inv_alias_lifecycle_guard_v1()'::regprocedure,'app_private.ind_source_uom_v1(bigint,text)'::regprocedure)
  UNION ALL SELECT 'view',c.oid::regclass::text,md5(pg_get_viewdef(c.oid,true)) FROM pg_class c WHERE c.oid IN ('app_private.v_ind_item_month_evidence'::regclass,'public.v_item_consumption_ind_monthly'::regclass,'public.v_stock_current_by_item'::regclass) ORDER BY 1,2
 LOOP RAISE NOTICE 'POSTIMAGE|%|%|%',r.k,r.n,r.h; END LOOP; END $$;
-- ================= R. rollback: exact restoration, re-apply, A5 idempotency and refusal ==============================================================================
\ir ind-final-correction-641-rollback.sql
SET search_path TO public;
CREATE FUNCTION pg_temp.assert_restored(p_tag text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_diff text;
BEGIN
 SELECT string_agg(k||' '||n,', ') INTO v_diff FROM (SELECT k,n,v FROM f_pre WHERE k IN ('fn','view') EXCEPT (SELECT 'fn',p.oid::regprocedure::text,md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text
     FROM pg_proc p WHERE p.prokind='f' UNION ALL SELECT 'view',c.oid::regclass::text,md5(pg_get_viewdef(c.oid,true))||'|'||pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'') FROM pg_class c WHERE c.relkind='v')) d;
 PERFORM pg_temp.fail_if(v_diff IS NOT NULL,p_tag||': differs from the production preimage: '||v_diff);
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace,'periodic_private'::regnamespace) AND p.prokind='f')<>(SELECT count(*) FROM f_pre WHERE k='fn'),p_tag||': function set differs');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM pg_class c WHERE c.relkind='v' AND c.relnamespace IN ('public'::regnamespace,'app_private'::regnamespace))<>(SELECT count(*) FROM f_pre WHERE k='view'),p_tag||': view set differs');
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped) OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='inv_stock_item_alias_lifecycle_guard_641'),p_tag||': column or trigger left behind');
 PERFORM pg_temp.fail_if(EXISTS (SELECT * FROM f_pre_alias EXCEPT SELECT * FROM public.inv_stock_item_alias) OR EXISTS (SELECT * FROM public.inv_stock_item_alias WHERE id IN (SELECT id FROM f_pre_alias) EXCEPT SELECT * FROM f_pre_alias)
   OR EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)'),p_tag||': alias rows (flags, notes, audit timestamps, A5) differ from the preimage');
 PERFORM pg_temp.fail_if(EXISTS (SELECT * FROM f_pre_purch EXCEPT SELECT * FROM public.fx_purchases_by_item) OR (SELECT count(*) FROM public.fx_purchases_by_item)<>(SELECT count(*) FROM f_pre_purch),p_tag||': purchases');
 PERFORM pg_temp.fail_if(md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8',p_tag||': planner');
END $$;
SELECT pg_temp.assert_restored('rollback 1');
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_monthly_consumption WHERE tally_item_name IN ('Bleaching powder','FxP8'))<16,'acquired consumption data preserved by the rollback');
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.tally_ind_stock_snapshot WHERE as_of_date=pg_temp.today())<20,'stock snapshots preserved by the rollback');
 PERFORM pg_temp.fail_if(pg_temp.stock(2673) IS NOT NULL,'the defect is back after the rollback (rollback is a true inverse)');
 RAISE NOTICE 'OK R1 rollback restored every definition, option, grant, alias flag, note and audit value exactly; acquired data preserved';
END $$;
-- A5 already present with the very same identity: the migration is idempotent, never duplicates, never rewrites it; the rollback then keeps it
INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key,note) VALUES (2663,'Copier Paper - A5 (80 GSM)','tally','mapped','consumable','copier paper - a5 (80 gsm)','owner-created');
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
SET search_path TO public;
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)')<>1 OR (SELECT note FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)')<>'owner-created','existing identical A5 left untouched');
 RAISE NOTICE 'OK R2 an existing identical A5 mapping is accepted, not duplicated or rewritten';
END $$;
\ir ind-final-correction-641-rollback.sql
SET search_path TO public;
DO $$ BEGIN
 PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)')<>1,'rollback keeps an A5 mapping it did not create');
 DELETE FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)';
END $$;
SELECT pg_temp.assert_restored('rollback 2');
-- A5 present with a DIFFERENT identity: the guard refuses, nothing is applied
INSERT INTO public.inv_stock_item_alias(inv_stock_item_id,tally_item_name,source_system,status,source_kind,alias_key) VALUES (2673,'Copier Paper - A5 (80 GSM)','tally','mapped','consumable','copier paper - a5 (80 gsm)');
SAVEPOINT ind_final_refuse;
\set ON_ERROR_STOP off
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_refuse;
DO $$ BEGIN
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped),'the guard refused: nothing applied');
 DELETE FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)';
 RAISE NOTICE 'OK R3 an A5 alias with a different identity aborts the migration before any change';
END $$;
-- drift: a changed preimage (here the stock view) aborts as well
UPDATE public.inv_stock_item_alias SET note='edited by hand' WHERE id=1863;
SAVEPOINT ind_final_drift2;
\set ON_ERROR_STOP off
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_drift2;
DO $$ BEGIN
 PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped),'a drifted alias preimage aborts the migration');
 UPDATE public.inv_stock_item_alias SET note='Owner confirmed identical A4 paper identity; consolidated 2662 into 2813 on 2026-11-28',last_updated_at='2026-11-28T08:56:19.579895+00' WHERE id=1863;
 RAISE NOTICE 'OK R4 a drifted alias preimage aborts the migration before any change';
END $$;
-- R6 the live option text is {security_barrier=true,security_invoker=t}: false or missing options refuse, the 'true' spelling is accepted, and the stored text is preserved either way
ALTER VIEW public.v_stock_current_by_item SET (security_invoker='false');
SAVEPOINT ind_final_opt1;
\set ON_ERROR_STOP off
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_opt1;
DO $$ BEGIN PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped),'security_invoker=false aborts the migration'); END $$;
ALTER VIEW public.v_stock_current_by_item SET (security_invoker='t');
ALTER VIEW public.v_stock_current_by_item RESET (security_barrier);
SAVEPOINT ind_final_opt2;
\set ON_ERROR_STOP off
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_opt2;
DO $$ BEGIN PERFORM pg_temp.fail_if(EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped),'a missing security_barrier aborts the migration'); END $$;
ALTER VIEW public.v_stock_current_by_item SET (security_barrier='true', security_invoker='true');
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
SET search_path TO public;
DO $$ BEGIN PERFORM pg_temp.fail_if((SELECT reloptions::text FROM pg_class WHERE oid='public.v_stock_current_by_item'::regclass)<>'{security_barrier=true,security_invoker=true}','the true spelling is accepted and preserved'); END $$;
\ir ind-final-correction-641-rollback.sql
SET search_path TO public;
DO $$ BEGIN PERFORM pg_temp.fail_if((SELECT reloptions::text FROM pg_class WHERE oid='public.v_stock_current_by_item'::regclass)<>'{security_barrier=true,security_invoker=true}','the rollback preserves the stored option text'); END $$;
ALTER VIEW public.v_stock_current_by_item SET (security_barrier='true', security_invoker='t');
SELECT pg_temp.assert_restored('rollback 4');
DO $$ BEGIN RAISE NOTICE 'OK R6 option booleans compared by meaning (t/true accepted, false/missing refused); stored text preserved by migration and rollback'; END $$;
-- R7 the rollback refuses to overwrite anything it did not create
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
SET search_path TO public;
SAVEPOINT ind_final_rb1;
ALTER FUNCTION app_private.ind_source_uom_v1(bigint,text) SET work_mem='64MB';
\set ON_ERROR_STOP off
\ir ind-final-correction-641-rollback.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_rb1;
DO $$ BEGIN PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped),'a changed post-image definition makes the rollback refuse'); END $$;
SAVEPOINT ind_final_rb2;
SELECT set_config('app.ind_alias_reactivation','approved',true), set_config('app.ind_alias_change_reason','test of an additional lifecycle change',true);
UPDATE public.inv_stock_item_alias SET is_current_stock_alias=false WHERE id=2154;
\set ON_ERROR_STOP off
\ir ind-final-correction-641-rollback.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_rb2;
DO $$ BEGIN PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped) OR (SELECT count(*) FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias)<>8,'an additional lifecycle change makes the rollback refuse'); END $$;
SAVEPOINT ind_final_rb3;
DROP TRIGGER inv_stock_item_alias_lifecycle_truncate_641 ON public.inv_stock_item_alias;
\set ON_ERROR_STOP off
\ir ind-final-correction-641-rollback.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_rb3;
DO $$ BEGIN PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped),'a missing lifecycle trigger makes the rollback refuse'); END $$;
SAVEPOINT ind_final_rb4;
SELECT set_config('app.ind_alias_reactivation','approved',true), set_config('app.ind_alias_change_reason','test of a retired identity change',true);
UPDATE public.inv_stock_item_alias SET status='unmapped' WHERE id=1862;
\set ON_ERROR_STOP off
\ir ind-final-correction-641-rollback.sql
\set ON_ERROR_STOP on
ROLLBACK TO SAVEPOINT ind_final_rb4;
DO $$ BEGIN PERFORM pg_temp.fail_if(NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped),'a changed retired identity makes the rollback refuse'); END $$;
-- a later dependent record keeps the A5 mapping
SAVEPOINT ind_final_rb5;
CREATE TABLE public.tally_purchases_vreg_snapshot(tally_item_name text);
INSERT INTO public.tally_purchases_vreg_snapshot VALUES ('Copier Paper - A5 (80 GSM)');
\ir ind-final-correction-641-rollback.sql
SET search_path TO public;
DO $$ BEGIN PERFORM pg_temp.fail_if((SELECT count(*) FROM public.inv_stock_item_alias WHERE alias_key='copier paper - a5 (80 gsm)')<>1,'A5 is kept once a purchase depends on it'); END $$;
ROLLBACK TO SAVEPOINT ind_final_rb5;
\ir ind-final-correction-641-rollback.sql
SET search_path TO public;
SELECT pg_temp.assert_restored('rollback 5');
DO $$ BEGIN RAISE NOTICE 'OK R7 the rollback refuses a changed post-image, an extra retirement, a changed retired identity or a missing trigger, and keeps a depended-on A5'; END $$;
-- final re-apply: identical post-state to the first application, then the rollback once more
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
SET search_path TO public;
DO $$ BEGIN
 PERFORM pg_temp.fail_if(EXISTS (SELECT k,n,v FROM f_post WHERE k IN ('fn','view') EXCEPT (SELECT 'fn',p.oid::regprocedure::text,md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text
     FROM pg_proc p WHERE p.prokind='f' UNION ALL SELECT 'view',c.oid::regclass::text,md5(pg_get_viewdef(c.oid,true))||'|'||pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'') FROM pg_class c WHERE c.relkind='v')),'re-apply reproduces the first post-state');
 PERFORM pg_temp.fail_if(pg_temp.stock(2673)<>10 AND pg_temp.stock(2673) IS NOT NULL,'re-applied stock');
 RAISE NOTICE 'OK R5 re-apply after rollback reproduces the first post-state';
END $$;
\ir ind-final-correction-641-rollback.sql
SET search_path TO public;
SELECT pg_temp.assert_restored('rollback 3');
-- ================= S. pipeline section for a caller with the queue AND the material board (production defect found at owner acceptance of #682) =================================
-- The candidate 20261222190036 aliased the snapshot table s inside section_v1, which declares a PL/pgSQL variable s: SQLSTATE 42702 for every caller that holds
-- production-execution-queue AND mrp-material-board, so every report document failed for them.  The earlier acceptance never called the pipeline section with both rights.
SET search_path TO public;
DO $$
DECLARE c jsonb; ops jsonb:='{"production-execution-queue":true,"mrp-material-board":true}'; hit boolean:=false;
BEGIN
 c:=jsonb_build_object('report_id','fx','kind','daily','from',current_date,'to',current_date,'mtd_from',date_trunc('month',current_date)::date,
   'capabilities','{"lenses":{"materials":{"view":true},"production":{"view":true}}}'::jsonb);
 BEGIN PERFORM periodic_private.section_v1(c,ops,'pipeline',200,0,true);
 EXCEPTION WHEN SQLSTATE '42702' THEN hit:=true; END;
 PERFORM pg_temp.fail_if(NOT hit,'S1 the harness reproduces the production defect (42702) on the uncorrected candidate');
 RAISE NOTICE 'OK S1 defect reproduced: pipeline section with both rights fails with 42702 before the correction';
END $$;
\ir ../../supabase/migrations/20261224150000_periodic_pipeline_gate_alias_fix_641.sql
SET search_path TO public;
DO $$
DECLARE c jsonb; ops jsonb:='{"production-execution-queue":true,"mrp-material-board":true}'; r jsonb; k text;
BEGIN
 FOREACH k IN ARRAY ARRAY['daily','weekly','monthly'] LOOP
  c:=jsonb_build_object('report_id','fx','kind',k,'from',current_date,'to',current_date,'mtd_from',date_trunc('month',current_date)::date,
    'capabilities','{"lenses":{"materials":{"view":true},"production":{"view":true}}}'::jsonb);
  r:=periodic_private.section_v1(c,ops,'pipeline',200,0,true);
  PERFORM pg_temp.fail_if(r->>'section'<>'pipeline' OR jsonb_typeof(r#>'{data,rows}')<>'array' OR r#>'{data,queue_gate_evidence}' IS NULL,'S2 pipeline section with the gate enrichment ('||k||'): '||left(r::text,300));
 END LOOP;
 -- without the queue modules the enrichment is not attempted and the section still reads
 c:=jsonb_build_object('report_id','fx','kind','daily','from',current_date,'to',current_date,'mtd_from',date_trunc('month',current_date)::date,
   'capabilities','{"lenses":{"production":{"view":true}}}'::jsonb);
 PERFORM pg_temp.fail_if(periodic_private.section_v1(c,'{}','pipeline',200,0,true)#>'{data,queue_gate_evidence}' IS NOT NULL,'S3 no gate enrichment without both rights');
 PERFORM pg_temp.fail_if(position('to_jsonb(s)' in pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))>0,'S4 the ambiguous alias is gone');
 RAISE NOTICE 'OK S2 pipeline section works for a caller with both rights on daily, weekly and monthly; no enrichment without them; alias corrected';
END $$;
\ir ../../supabase/migrations/20261224150000_periodic_pipeline_gate_alias_fix_641.sql
DO $$ BEGIN RAISE NOTICE 'OK S5 the correction is idempotent'; END $$;
-- S6 permission matrix: both queue rights, either right alone, neither, and restricted reporting access.  The failure above was reachable only with BOTH rights, so every
-- combination is exercised for every kind and every section that reads the queue evidence, and the VISIBILITY (who receives the gate enrichment) is asserted, not only success.
DO $$
DECLARE k text; sec text; cs text; os text; ops jsonb; caps jsonb; c jsonb; r jsonb; enrich boolean; both_rights boolean; mat boolean; n int:=0;
BEGIN
 FOREACH k IN ARRAY ARRAY['daily','weekly','monthly'] LOOP
  FOREACH os IN ARRAY ARRAY['both','queue','board','neither'] LOOP
   FOREACH cs IN ARRAY ARRAY['materials+production','production','none'] LOOP
    ops:=CASE os WHEN 'both' THEN '{"production-execution-queue":true,"mrp-material-board":true}'::jsonb WHEN 'queue' THEN '{"production-execution-queue":true}'::jsonb
         WHEN 'board' THEN '{"mrp-material-board":true}'::jsonb ELSE '{}'::jsonb END;
    caps:=CASE cs WHEN 'materials+production' THEN '{"lenses":{"materials":{"view":true},"production":{"view":true}}}'::jsonb WHEN 'production' THEN '{"lenses":{"production":{"view":true}}}'::jsonb
          ELSE '{"lenses":{}}'::jsonb END;
    c:=jsonb_build_object('report_id','fx','kind',k,'from',current_date,'to',current_date,'mtd_from',date_trunc('month',current_date)::date,'capabilities',caps);
    both_rights:=os='both'; mat:=cs='materials+production';
    FOREACH sec IN ARRAY ARRAY['pipeline','material_shortages','exception_diagnostics'] LOOP
     r:=periodic_private.section_v1(c,ops,sec,200,0,true);   -- must never raise, whatever the rights
     PERFORM pg_temp.fail_if(r->>'section'<>sec,'S6 envelope '||k||'/'||os||'/'||cs||'/'||sec);
     n:=n+1;
    END LOOP;
    r:=periodic_private.section_v1(c,ops,'pipeline',200,0,true);
    enrich:=(r#>'{data,queue_gate_evidence}') IS NOT NULL;
    PERFORM pg_temp.fail_if(enrich IS DISTINCT FROM (both_rights AND mat),format('S6 visibility: gate enrichment for ops=%s caps=%s kind=%s is %s',os,cs,k,enrich));
    PERFORM pg_temp.fail_if(NOT both_rights AND (r#>'{data,active_queue_coverage}') IS NOT NULL,'S6 coverage leaked to '||os||'/'||cs);
    -- restricted reporting access: with no lens at all no row-level data may be returned
    IF cs='none' THEN
     PERFORM pg_temp.fail_if(coalesce(jsonb_array_length(r#>'{data,rows}'),0)>0 AND r->>'status'<>'WITHHELD','S6 restricted access must not return rows ('||os||'/'||k||'): '||left(r::text,200));
    END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 RAISE NOTICE 'OK S6 permission matrix: % section calls over 3 kinds x 4 right combinations x 3 lens sets; enrichment only with both rights plus the materials lens; nothing raised', n;
END $$;
DO $$ BEGIN RAISE NOTICE 'IND_FINAL_641_PASS'; END $$;
ROLLBACK TO SAVEPOINT ind_final_641;
