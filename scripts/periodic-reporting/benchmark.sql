\set ON_ERROR_STOP on
BEGIN;
SET ROLE authenticated;
SET test.actor='00000000-0000-0000-0000-000000000001';
SET test.entry='yes';
SET "test.full"='yes';
SET test.ops='yes';
SET test.export='yes';
SET test.finance_export='yes';
\timing on
SELECT public.ei_periodic_generate_v1('daily','2026-12-14') AS daily \gset
SELECT public.ei_periodic_generate_v1('weekly','2026-12-13') AS weekly \gset
SELECT public.ei_periodic_generate_v1('monthly','2026-11-30') AS monthly \gset
SELECT pg_column_size(public.ei_periodic_retrieve_v1(:'monthly')) monthly_bytes;
\timing off
ROLLBACK;
