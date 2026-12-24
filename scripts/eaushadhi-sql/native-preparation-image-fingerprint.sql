-- E-Aushadhi native preparation: read-only object fingerprint (pre-image / post-image verification).
-- SELECT only. Safe against production. Output: one line per object, "kind|object|fingerprint", sorted.
-- Scope: every function, view, trigger, table (columns + constraints + indexes) and policy in schemas public and regulatory whose name contains
-- "eaushadhi", plus the two existing tables the migration extends (regulatory.source_composition_line and regulatory.formulation_version), so the same
-- query produces the pre-image and the post-image.
-- Function fingerprint = md5(source || config || security definer || volatility || arguments || result || ACL sorted). View fingerprint = md5(definition || reloptions || ACL).
-- Fingerprints of definitions are comparable only between servers of the same PostgreSQL major version (production is 17.4; compare with the PG17 CI run).
select kind || '|' || obj || '|' || fp as line
from (
  select 'function' as kind, p.pronamespace::regnamespace::text || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as obj,
         md5(p.prosrc || '|' || coalesce(p.proconfig::text, '') || '|' || p.prosecdef::text || '|' || p.provolatile::text || '|' || pg_get_function_arguments(p.oid) || '|' ||
             pg_get_function_result(p.oid) || '|' || coalesce((select string_agg(x, ',' order by x) from unnest(p.proacl::text[]) x), '')) as fp
    from pg_proc p
   where p.pronamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and p.proname ilike '%eaushadhi%' and p.prokind = 'f'
  union all
  select 'view', c.oid::regclass::text,
         md5(pg_get_viewdef(c.oid) || '|' || coalesce(c.reloptions::text, '') || '|' || coalesce((select string_agg(x, ',' order by x) from unnest(c.relacl::text[]) x), ''))
    from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and c.relkind in ('v', 'm') and c.relname ilike '%eaushadhi%'
  union all
  select 'table', c.oid::regclass::text,
         md5(coalesce((select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' order by a.attnum)
                         from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '') || '|' ||
             coalesce((select string_agg(pg_get_constraintdef(k.oid), ',' order by k.conname) from pg_constraint k where k.conrelid = c.oid and k.contype <> 'n'), '') || '|' ||
             coalesce((select string_agg(regexp_replace(pg_get_indexdef(i.indexrelid), '^CREATE (UNIQUE )?INDEX \S+ ', 'CREATE \1INDEX '), ',' order by pg_get_indexdef(i.indexrelid)) from pg_index i where i.indrelid = c.oid), '') || '|' ||
             coalesce((select string_agg(x, ',' order by x) from unnest(c.relacl::text[]) x), ''))
    from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and c.relkind in ('r', 'p') and (c.relname ilike '%eaushadhi%' or c.relname in ('source_composition_line', 'formulation_version'))
  union all
  select 'trigger', t.tgrelid::regclass::text || '.' || t.tgname, md5(pg_get_triggerdef(t.oid))
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where not t.tgisinternal and c.relnamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and (c.relname ilike '%eaushadhi%' or c.relname in ('source_composition_line', 'formulation_version'))
  union all
  select 'policy', pol.schemaname || '.' || pol.tablename || '.' || pol.policyname, md5(pol.cmd || '|' || coalesce(pol.qual, '') || '|' || coalesce(pol.with_check, '') || '|' || pol.roles::text)
    from pg_policies pol where pol.schemaname in ('public', 'regulatory') and pol.tablename ilike '%eaushadhi%'
) x
order by 1;
