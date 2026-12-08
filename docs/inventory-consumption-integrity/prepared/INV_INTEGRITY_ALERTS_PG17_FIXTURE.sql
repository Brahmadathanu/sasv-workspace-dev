-- Isolated PG17 fixture for 20261208111917_inv_integrity_alert_rules.sql. Stubs only the tables/views the rules read. No production access.
\set ON_ERROR_STOP on
create role service_role; create role anon; create role authenticated;
create schema app_private; create schema cron;
create table cron.job(jobid int, jobname text, command text);
create table cron.job_run_details(jobid int, status text, start_time timestamptz, return_message text);
insert into cron.job values (75,'inv_movement_recovery_hourly','x'),(76,'inv_preview_material_month_refresh','y');
create function cron.alter_job(job_id int, command text) returns void language sql as $$ update cron.job set command=$2 where jobid=$1 $$;
create table public.inv_movement_receipt(company text, vreg_date date, outcome text, created_at timestamptz);
create table public.v_inv_movement_etl_health(company text, fy_from date, fy_to date, last_complete_day date, complete_days int, expected_days int, failed_days int, unavailable_days int, days_behind int);
create table public.inv_movement_company(company text, fy_from date, fy_to date, active boolean);
create table public.v_inv_movement_receipted_day(company text, extract_date date, last_attempt_status text);
create table app_private.inv_month_projection_dirty(month_start date);
create table app_private.inv_month_projection_control(singleton boolean, revision bigint, rebuild_all boolean, calendar_month date, published_at timestamptz);
create table app_private.inv_recovery_run(checked_at timestamptz not null default now(), result jsonb);
create table public.inv_movement_line(company text, voucher_guid text, line_key text, voucher_date date, line_hash text, tally_item_name text);
create table public.inv_movement_demand_scope(company text, voucher_guid text, line_key text, voucher_date date, line_hash text, master_hash text, affected_items bigint[] default '{}', evidence_item_ids bigint[] default '{}', category_code text, group_code text);
create function public.inv_movement_scope_master_hash(p_name text,p_items bigint[],p_category text,p_group text) returns text language sql stable as $$ select 'H' $$;
\ir :migration
create temp table res(n int, name text, ok boolean);
create function pg_temp.chk(n int, name text, cond boolean) returns void language sql as $$ insert into res values (n,name,cond) $$;
create function pg_temp.rules() returns text[] language sql as $$ select coalesce(array_agg(rule order by rule),'{}') from app_private.inv_integrity_exceptions() $$;
\set today '(now() at time zone ''Asia/Kolkata'')::date'
-- clean baseline
insert into public.inv_movement_company values ('C', :today - 100, :today + 200, true);
insert into public.v_inv_movement_etl_health values ('C', :today - 100, :today + 200, :today - 1, 100, 100, 0, 0, 0);
insert into public.v_inv_movement_receipted_day select 'C', :today - o, 'SUCCESS' from generate_series(1,8) o;
insert into app_private.inv_month_projection_control values (true, 1, false, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, now());
insert into cron.job_run_details values (76,'succeeded', now() - interval '2 minutes','1 row');
select pg_temp.chk(1,'clean state has no exceptions', pg_temp.rules() = '{}');
-- 1 unrecovered extraction failure (older than 24h, no later success) fires; later success clears
insert into public.inv_movement_receipt values ('C', :today - 3, 'FAILED', now() - interval '2 days');
select pg_temp.chk(2,'failed receipt older than 24h fires', pg_temp.rules() = array['UNRECOVERED_EXTRACTION_FAILURE']);
insert into public.inv_movement_receipt values ('C', :today - 3, 'SUCCESS', now() - interval '1 day');
select pg_temp.chk(3,'later success clears it', pg_temp.rules() = '{}');
insert into public.inv_movement_receipt values ('C', :today - 2, 'FAILED', now() - interval '2 hours');
select pg_temp.chk(4,'fresh failure (under 24h) does not fire yet', pg_temp.rules() = '{}');
-- 2 coverage
update public.v_inv_movement_etl_health set failed_days = 1;
select pg_temp.chk(5,'failed coverage days fire high', exists (select 1 from app_private.inv_integrity_exceptions() where rule='MISSING_REPORTING_COVERAGE' and severity='high'));
update public.v_inv_movement_etl_health set failed_days = 0, days_behind = 5;
select pg_temp.chk(6,'lag over two days fires', pg_temp.rules() = array['MISSING_REPORTING_COVERAGE']);
update public.v_inv_movement_etl_health set days_behind = 0;
-- 3 stale dispositions
insert into public.inv_movement_line values ('C','g','g#1', :today - 5, 'lh', 'RM - X');
insert into public.inv_movement_demand_scope(company,voucher_guid,line_key,voucher_date,line_hash,master_hash) values ('C','g','g#1', :today - 5, 'lh', 'H');
select pg_temp.chk(7,'matching disposition is not stale', pg_temp.rules() = '{}');
update public.inv_movement_demand_scope set master_hash = 'OLD';
select pg_temp.chk(8,'mismatched fingerprint is stale', pg_temp.rules() = array['STALE_DEMAND_DISPOSITIONS']);
update public.inv_movement_demand_scope set master_hash = 'H', line_hash = 'amended';
select pg_temp.chk(9,'amended line is not counted as a stale fingerprint', pg_temp.rules() = '{}');
update public.inv_movement_demand_scope set line_hash = 'lh';
-- 4 projection publication
insert into app_private.inv_month_projection_dirty(month_start, marked_at) values (date_trunc('month', now())::date, now() - interval '5 minutes');
select pg_temp.chk(10,'recent dirty month is not overdue', pg_temp.rules() = '{}');
update app_private.inv_month_projection_dirty set marked_at = now() - interval '30 minutes';
select pg_temp.chk(11,'dirty month older than 15 minutes fires', pg_temp.rules() = array['OVERDUE_PROJECTION_PUBLICATION']);
delete from app_private.inv_month_projection_dirty;
update app_private.inv_month_projection_control set rebuild_all = true, published_at = now() - interval '30 minutes';
select pg_temp.chk(12,'stalled full rebuild fires', pg_temp.rules() = array['OVERDUE_PROJECTION_PUBLICATION']);
update app_private.inv_month_projection_control set rebuild_all = false, published_at = now();
-- 5 refresh failures
insert into cron.job_run_details values (76,'failed', now(), 'boom');
select pg_temp.chk(13,'failed refresh run fires', pg_temp.rules() = array['PROJECTION_REFRESH_FAILED']);
insert into cron.job_run_details values (76,'succeeded', now() + interval '1 second', '1 row');
select pg_temp.chk(14,'next successful run clears it', pg_temp.rules() = '{}');
update cron.job_run_details set start_time = now() - interval '1 hour';
select pg_temp.chk(15,'no refresh run for 20+ minutes fires', pg_temp.rules() = array['PROJECTION_REFRESH_FAILED']);
update cron.job_run_details set start_time = now();
-- 6 freshness
update public.v_inv_movement_receipted_day set last_attempt_status = 'FAILED' where extract_date = :today - 4;
select pg_temp.chk(16,'a recent day without success fires', pg_temp.rules() = array['REPORTING_FRESHNESS_FAILURE']);
update public.v_inv_movement_receipted_day set last_attempt_status = 'SUCCESS';
-- recording and clearing in the recovery log
update public.v_inv_movement_etl_health set failed_days = 1;
select pg_temp.chk(17,'record returns active exceptions', jsonb_array_length(app_private.record_inv_integrity_exceptions()) = 1);
select pg_temp.chk(18,'exception set logged once', (select count(*) from app_private.inv_recovery_run where result ? 'integrity_exceptions') = 1);
update public.v_inv_movement_etl_health set failed_days = 0;
select app_private.record_inv_integrity_exceptions() is not null;
select pg_temp.chk(19,'clear is logged as cleared', (select (result->>'cleared')::boolean from app_private.inv_recovery_run order by checked_at desc limit 1));
select app_private.record_inv_integrity_exceptions() is not null;
select pg_temp.chk(20,'quiet state after clear logs nothing further', (select count(*) from app_private.inv_recovery_run) = 2);
select pg_temp.chk(21,'cron 75 rewired', (select command from cron.job where jobid=75) like '%record_inv_integrity_exceptions%' and (select command from cron.job where jobid=75) like '%recover_inv_extraction%');
select pg_temp.chk(22,'view and functions closed to anon/authenticated', not has_table_privilege('anon','public.v_inv_integrity_exceptions','select') and not has_table_privilege('authenticated','public.v_inv_integrity_exceptions','select') and has_table_privilege('service_role','public.v_inv_integrity_exceptions','select') and not has_function_privilege('authenticated','app_private.inv_integrity_exceptions()','execute'));
select n, name, case when ok then 'ok' else 'FAIL' end from res order by n;
select case when bool_and(ok) and count(*)=22 then 'ALERTS_FIXTURE_PASS' else 'ALERTS_FIXTURE_FAIL' end from res;
