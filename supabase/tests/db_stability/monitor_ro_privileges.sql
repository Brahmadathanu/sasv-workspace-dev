-- Effective-privilege check for monitor_ro. Read-only; every row must have ok = true.
select 'R1 role flags' chk, (select not rolsuper and not rolbypassrls and not rolcreatedb and not rolcreaterole and not rolreplication and not rolinherit and rolconnlimit=2 from pg_roles where rolname='monitor_ro') ok, '' d
union all select 'R2 no role memberships', count(*)=0, count(*)||' memberships' from pg_auth_members m join pg_roles r on r.oid=m.member where r.rolname='monitor_ro'
union all select 'R3 role timeouts + read-only', (select setconfig @> array['statement_timeout=10s','lock_timeout=2s','default_transaction_read_only=on'] from pg_db_role_setting s join pg_roles r on r.oid=s.setrole where r.rolname='monitor_ro'), ''
union all select 'R4 no reachable table/view/sequence privilege (schema USAGE required; platform pg_net schema reported separately in R9)', count(*)=0, count(*)||' relations' from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','v','m','p','f','S') and n.nspname not in ('pg_catalog','information_schema')
    and has_schema_privilege('monitor_ro',n.oid,'USAGE') and n.nspname<>'net'
    and (has_table_privilege('monitor_ro',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or (c.relkind='m' and has_table_privilege('monitor_ro',c.oid,'MAINTAIN')))
union all select 'R5 no SECURITY DEFINER execute outside monitor.*', count(*)=0, coalesce(string_agg(n.nspname||'.'||p.proname,','),'') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname not in ('pg_catalog','information_schema','monitor') and has_schema_privilege('monitor_ro',n.oid,'USAGE') and p.prosecdef and has_function_privilege('monitor_ro',p.oid,'EXECUTE')
union all select 'R6 monitor functions: monitor_ro yes, anon/authenticated no', (select count(*) from pg_proc p where p.pronamespace='monitor'::regnamespace and has_function_privilege('monitor_ro',p.oid,'EXECUTE'))=
  (select count(*) from pg_proc p where p.pronamespace='monitor'::regnamespace)
  and (select count(*) from pg_proc p where p.pronamespace='monitor'::regnamespace and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))=0, ''
union all select 'R7 no CREATE on any schema', count(*)=0, count(*)||' schemas' from pg_namespace n where has_schema_privilege('monitor_ro',n.oid,'CREATE')
union all select 'R8 inherited PUBLIC function execute (informational)', true, count(*)||' functions' from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','app_private') and has_function_privilege('monitor_ro',p.oid,'EXECUTE')
union all select 'R9 INHERITED platform grant (informational): reachable net.* relations via PUBLIC', true, coalesce(string_agg(c.relname,','),'none') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='net' and c.relkind='r' and has_schema_privilege('monitor_ro',n.oid,'USAGE') and has_table_privilege('monitor_ro',c.oid,'SELECT,INSERT,UPDATE,DELETE')
union all select 'R10 login disabled until acceptance', (select not rolcanlogin from pg_roles where rolname='monitor_ro'), '';
