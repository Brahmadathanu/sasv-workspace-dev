DO $guard$ BEGIN
 IF md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))<>'7b58de553b27ec39d6bf13c2fcc6ed7b' THEN RAISE EXCEPTION 'Preimage drift: section_v1'; END IF;
 IF md5(pg_get_functiondef('periodic_private.render(jsonb,jsonb)'::regprocedure))<>'223ffe3093f7d518918f97304146339e' THEN RAISE EXCEPTION 'Preimage drift: render'; END IF;
 IF (SELECT count(*) FROM cron.job WHERE jobid IN (36,37,38,39,44,80,81,82) AND active)<>8 THEN RAISE EXCEPTION 'Existing schedules drifted'; END IF;
END $guard$;
-- Issue #641 follow-up: specific sales reasons are no longer overridden, and the freshness fingerprint is derived from the
-- complete recursive dependency graph of the canonical material evidence view (relations, view definitions, functions).
CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_catalog()
RETURNS TABLE(kind text, oid oid, name text)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $c$
WITH RECURSIVE vw(o,d) AS (
  SELECT to_regclass('periodic_private.v_independent_stage_material_evidence')::oid,0
   WHERE to_regclass('periodic_private.v_independent_stage_material_evidence') IS NOT NULL
  UNION
  SELECT dep.refobjid,vw.d+1 FROM vw JOIN pg_rewrite rw ON rw.ev_class=vw.o
   JOIN pg_depend dep ON dep.objid=rw.oid AND dep.classid='pg_rewrite'::regclass AND dep.refclassid='pg_class'::regclass AND dep.refobjid<>vw.o
   WHERE vw.d<12),
 rel AS (SELECT DISTINCT c.oid,c.relkind,n.nspname||'.'||c.relname nm FROM vw JOIN pg_class c ON c.oid=vw.o JOIN pg_namespace n ON n.oid=c.relnamespace),
 fn0 AS (SELECT DISTINCT p.oid FROM rel JOIN pg_rewrite rw ON rw.ev_class=rel.oid
   JOIN pg_depend d ON d.objid=rw.oid AND d.classid='pg_rewrite'::regclass AND d.refclassid='pg_proc'::regclass
   JOIN pg_proc p ON p.oid=d.refobjid JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog','information_schema')),
 fnr(o,d) AS (
  SELECT oid,0 FROM fn0
  UNION
  SELECT p2.oid,fnr.d+1 FROM fnr JOIN pg_proc p1 ON p1.oid=fnr.o
   JOIN pg_proc p2 ON p2.oid<>p1.oid AND p2.prokind='f' AND p2.pronamespace IN (SELECT oid FROM pg_namespace WHERE nspname IN ('public','costing','app_private','periodic_private'))
    AND p1.prosrc ~* ('(^|[^a-z0-9_])'||p2.proname||'[[:space:]]*\(')
   WHERE fnr.d<3),
 fnb AS (SELECT p.oid,p.prosrc,n.nspname||'.'||p.proname nm FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.oid IN (SELECT o FROM fnr)),
 ft AS (SELECT DISTINCT c.oid,n.nspname||'.'||c.relname nm FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE c.relkind IN ('r','p','m') AND n.nspname IN ('public','costing','app_private','periodic_private') AND length(c.relname)>5
     AND EXISTS(SELECT 1 FROM fnb WHERE fnb.prosrc ~* ('(^|[^a-z0-9_])('||n.nspname||'\.)?'||c.relname||'([^a-z0-9_]|$)')))
SELECT 'view'::text,rel.oid,rel.nm FROM rel WHERE relkind='v'
UNION SELECT 'table',rel.oid,rel.nm FROM rel WHERE relkind IN ('r','p','m','f')
UNION SELECT 'table',ft.oid,ft.nm FROM ft
UNION SELECT 'function',fnb.oid,fnb.nm FROM fnb
$c$;

CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_revision() RETURNS text
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $r$
 SELECT md5(jsonb_build_object(
  'tables',(SELECT md5(coalesce(string_agg(k.name||':'||c.relfilenode||':'||coalesce(s.n_tup_ins,0)||'/'||coalesce(s.n_tup_upd,0)||'/'||coalesce(s.n_tup_del,0),';' ORDER BY k.name),''))
     FROM app_private.material_readiness_dependency_catalog() k JOIN pg_class c ON c.oid=k.oid LEFT JOIN pg_stat_user_tables s ON s.relid=k.oid WHERE k.kind='table'),
  'definitions',(SELECT md5(coalesce(string_agg(k.name||':'||CASE k.kind
        WHEN 'view' THEN (SELECT md5(string_agg(rw.ev_action::text,'|' ORDER BY rw.rulename)) FROM pg_rewrite rw WHERE rw.ev_class=k.oid)
        ELSE (SELECT md5(p.prosrc||coalesce(p.proconfig::text,'')) FROM pg_proc p WHERE p.oid=k.oid) END,';' ORDER BY k.kind,k.name),''))
     FROM app_private.material_readiness_dependency_catalog() k WHERE k.kind IN ('view','function')))::text)
$r$;

-- Audit helper (not on any read path): relations of the evidence graph that the revision would not cover. Must return no rows.
CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_audit() RETURNS TABLE(kind text,name text)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $a$
 SELECT k.kind,k.name FROM app_private.material_readiness_dependency_catalog() k
 WHERE k.kind='table' AND NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=k.oid AND c.relkind IN ('r','p','m'))
$a$;
REVOKE ALL ON FUNCTION app_private.material_readiness_dependency_catalog(),app_private.material_readiness_dependency_revision(),app_private.material_readiness_dependency_audit() FROM PUBLIC,anon,authenticated;

DO $patch$ DECLARE d text; n text;
BEGIN
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure); n:=d;
 n:=replace(n,$o$ IF lens='sales' AND v->>'import_completeness'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;$o$,
  $o$ IF lens='sales' AND v->>'import_completeness'='NOT_CERTIFIED' THEN IF s<>'UNAVAILABLE' THEN s:='PARTIAL'; END IF; reason:=coalesce(reason,'NOT_CERTIFIED'); END IF;$o$);
 IF n=d THEN RAISE EXCEPTION 'followup patch 1 did not apply'; END IF; d:=n;
 n:=replace(n,$o$   IF NOT EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'UNAVAILABLE') THEN s:='UNAVAILABLE'; END IF;$o$,
  $o$   IF NOT EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'UNAVAILABLE') THEN s:='UNAVAILABLE'; END IF;
   IF v#>>'{current,availability,state}' IN ('NO_SALES_DATA','NOT_AVAILABLE_FOR_PERIOD') THEN reason:='SALES_NOT_AVAILABLE_FOR_PERIOD';
   ELSIF v#>>'{current,availability,state}'='SOURCE_LAGS_REQUEST' THEN reason:='SALES_SOURCE_LAGS_REQUESTED_PERIOD'; END IF;$o$);
 IF n=d THEN RAISE EXCEPTION 'followup patch 2 did not apply'; END IF;
 EXECUTE n;
END $patch$;
REVOKE ALL ON FUNCTION periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean) FROM PUBLIC,anon,authenticated;
