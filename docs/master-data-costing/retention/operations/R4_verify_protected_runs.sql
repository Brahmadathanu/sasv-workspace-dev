-- Save and compare separate read-only samples around the pilot and approved bulk group.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='90s';
SELECT format($query$
 SELECT %L AS relation,r.id AS refresh_run_id,count(d.%I) AS detail_rows
 FROM costing.costing_refresh_run r
 LEFT JOIN %I.%I d ON d.%I=r.id
 WHERE r.id IN (122,143) OR r.period_start>='2026-11-01'
 GROUP BY r.id ORDER BY r.id$query$,
 table_schema||'.'||table_name,run_column,table_schema,table_name,run_column)
FROM costing_retention.fn_purge_order() ORDER BY ord
\gexec
COMMIT;
