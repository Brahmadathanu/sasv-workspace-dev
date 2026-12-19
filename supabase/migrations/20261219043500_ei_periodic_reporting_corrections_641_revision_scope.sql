CREATE OR REPLACE FUNCTION app_private.material_readiness_dependency_revision() RETURNS text
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $r$
 SELECT md5(jsonb_build_object(
  'tables',(SELECT md5(coalesce(string_agg(k.name||':'||c.relfilenode||':'||coalesce(s.n_tup_ins,0)||'/'||coalesce(s.n_tup_upd,0)||'/'||coalesce(s.n_tup_del,0),';' ORDER BY k.name),''))
     FROM app_private.material_readiness_dependency_catalog() k JOIN pg_class c ON c.oid=k.oid LEFT JOIN pg_stat_user_tables s ON s.relid=k.oid
     WHERE k.kind='table' AND k.name NOT IN ('public.external_reviewer_access_subject','public.user_permissions_canonical')),
  'definitions',(SELECT md5(coalesce(string_agg(k.name||':'||CASE k.kind
        WHEN 'view' THEN (SELECT md5(string_agg(rw.ev_action::text,'|' ORDER BY rw.rulename)) FROM pg_rewrite rw WHERE rw.ev_class=k.oid)
        ELSE (SELECT md5(p.prosrc||coalesce(p.proconfig::text,'')) FROM pg_proc p WHERE p.oid=k.oid) END,';' ORDER BY k.kind,k.name),''))
     FROM app_private.material_readiness_dependency_catalog() k WHERE k.kind IN ('view','function')))::text)
$r$;

REVOKE ALL ON FUNCTION app_private.material_readiness_dependency_revision() FROM PUBLIC,anon,authenticated;
