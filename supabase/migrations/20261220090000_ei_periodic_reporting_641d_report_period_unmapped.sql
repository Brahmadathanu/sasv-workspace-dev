-- Issue 641 final package: sales_coverage.data.report_period_raw_unmapped (report context from-date through least(d,lat); NULL when no applicable period).
-- raw_unmapped stays month-to-date. Idempotent: reconciles the definition already applied through the SQL editor, or applies it; never re-patches.
DO $patch$
DECLARE d text; n text; acl text;
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure;
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 IF position('report_period_raw_unmapped' in d)>0 THEN RETURN; END IF;
 n:=replace(d,'least(d,lat)),''days_not_yet_available'',','least(d,lat)),''report_period_raw_unmapped'',CASE WHEN (c->>''from'')::date<=least(d,lat) THEN periodic_private.sales_raw_unmapped((c->>''from'')::date,least(d,lat)) ELSE NULL::jsonb END,''days_not_yet_available'',');
 IF n=d THEN RAISE EXCEPTION 'section_v1 report-period unmapped hook text not found'; END IF;
 EXECUTE n;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
END $patch$;
