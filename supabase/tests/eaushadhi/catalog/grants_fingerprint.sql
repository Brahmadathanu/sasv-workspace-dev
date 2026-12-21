-- READ-ONLY authorization fingerprint (EA-SERVER-FINAL-CLOSURE). Pure pg_catalog metadata; no data is read.
-- Run unchanged against production (SELECT-only session) and the isolated catalog; compare row by row.
-- Output: kind | object | md5(detail) | n.   Owners are normalised: any superuser/`postgres` owner prints as OWNER.
with
roles_of_interest(r) as (values ('anon'),('authenticated'),('service_role'),('authenticator'),('postgres'),('supabase_admin'),('service_role')),
rel(sch, rel) as (values
 ('regulatory','audit_event'),('regulatory','controlled_term'),('regulatory','controlled_term_alias'),('regulatory','document_asset'),
 ('regulatory','eaushadhi_composition_run'),('regulatory','eaushadhi_composition_stage'),('regulatory','eaushadhi_line_review'),
 ('regulatory','eaushadhi_portal_entry_gate'),('regulatory','eaushadhi_product_action_review'),('regulatory','eaushadhi_product_classification_review'),
 ('regulatory','eaushadhi_product_review'),('regulatory','eaushadhi_product_workflow'),('regulatory','eaushadhi_qc_evidence_binding'),
 ('regulatory','eaushadhi_qc_lab_basis'),('regulatory','eaushadhi_qc_fact_acceptance'),('regulatory','eaushadhi_qc_report_reservation'),('regulatory','eaushadhi_qc_report_event'),('regulatory','eaushadhi_qc_evidence_supersession'),('regulatory','eaushadhi_qc_prep_run'),('regulatory','eaushadhi_qc_preparation'),('regulatory','eaushadhi_qc_stage'),
 ('regulatory','eaushadhi_role_grant'),('regulatory','eaushadhi_worker_run'),('regulatory','formulation_version'),('regulatory','portal_option'),
 ('regulatory','product_controlled_declaration'),('regulatory','product_document'),('regulatory','product_dossier'),('regulatory','product_pharmacological_action'),
 ('regulatory','reconciliation_issue'),('regulatory','source_composition_line'),('regulatory','source_product_resolution'),('regulatory','term_portal_mapping'),
 ('public','products'),('public','user_permissions_canonical'),('regulatory','licensed_product_scope'),('regulatory','v_product_dossier_readiness'),('public','v_product_details'))
select kind, obj, md5(v), n from (
  -- table / view privileges per grantee (relation level); PUBLIC printed as PUBLIC
  select 'rel_priv' kind, rel.sch||'.'||rel.rel obj,
         coalesce((select string_agg(coalesce(r.rolname,'PUBLIC')||'='||x.privilege_type||case when x.is_grantable then '*' else '' end, '|' order by coalesce(r.rolname,'PUBLIC'), x.privilege_type)
                     from aclexplode(c.relacl) x left join pg_roles r on r.oid = x.grantee
                    where coalesce(r.rolname,'PUBLIC') in ('anon','authenticated','service_role','authenticator','PUBLIC')), '') v, 1 n
    from rel join pg_class c on c.oid = to_regclass(rel.sch||'.'||rel.rel)
  union all
  -- column-level privilege exceptions
  select 'col_priv', rel.sch||'.'||rel.rel,
         coalesce((select string_agg(a.attname||':'||coalesce(r.rolname,'PUBLIC')||'='||x.privilege_type, '|' order by a.attname, coalesce(r.rolname,'PUBLIC'), x.privilege_type)
                     from pg_attribute a, aclexplode(a.attacl) x left join pg_roles r on r.oid = x.grantee
                    where a.attrelid = c.oid and a.attacl is not null and coalesce(r.rolname,'PUBLIC') in ('anon','authenticated','service_role','authenticator','PUBLIC')), ''), 1
    from rel join pg_class c on c.oid = to_regclass(rel.sch||'.'||rel.rel)
  union all
  -- relation security: owner (normalised), RLS flags, security_invoker option for views
  select 'rel_owner_rls', rel.sch||'.'||rel.rel,
         case when ro.rolsuper or ro.rolname = 'postgres' then 'OWNER' else ro.rolname end||':'||c.relrowsecurity::text||c.relforcerowsecurity::text||':'||coalesce(array_to_string(c.reloptions, ','), ''), 1
    from rel join pg_class c on c.oid = to_regclass(rel.sch||'.'||rel.rel) join pg_roles ro on ro.oid = c.relowner
  union all
  -- every e-Aushadhi function in regulatory/public that EXISTS in the catalog: EXECUTE per grantee, owner, SECURITY DEFINER, search_path
  select 'fn_exec', n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
         coalesce((select string_agg(coalesce(r.rolname,'PUBLIC')||'='||x.privilege_type, '|' order by coalesce(r.rolname,'PUBLIC'))
                     from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x left join pg_roles r on r.oid = x.grantee
                    where coalesce(r.rolname,'PUBLIC') in ('anon','authenticated','service_role','authenticator','PUBLIC')), '')
         ||'#'||case when ro.rolsuper or ro.rolname = 'postgres' then 'OWNER' else ro.rolname end||'#'||p.prosecdef::text||'#'||coalesce(array_to_string(p.proconfig, ','), ''), 1
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_roles ro on ro.oid = p.proowner
   where n.nspname in ('regulatory','public') and p.prokind = 'f'
     and (p.proname ~ '^(rpc_)?eaushadhi_' or p.proname in ('normalize_controlled_term_alias','trg_audit_row','trg_set_updated_at'))
  union all
  -- schema USAGE/CREATE
  select 'schema_priv', n.nspname,
         coalesce((select string_agg(coalesce(r.rolname,'PUBLIC')||'='||x.privilege_type, '|' order by coalesce(r.rolname,'PUBLIC'), x.privilege_type)
                     from aclexplode(n.nspacl) x left join pg_roles r on r.oid = x.grantee
                    where coalesce(r.rolname,'PUBLIC') in ('anon','authenticated','service_role','authenticator','PUBLIC')), ''), 1
    from pg_namespace n where n.nspname in ('regulatory','public','storage')
  union all
  -- default privileges that would apply to future objects created in those schemas
  select 'default_acl', coalesce(n.nspname,'*')||':'||pg_get_userbyid(d.defaclrole)||':'||d.defaclobjtype::text,
         coalesce((select string_agg(coalesce(r.rolname,'PUBLIC')||'='||x.privilege_type, '|' order by coalesce(r.rolname,'PUBLIC'), x.privilege_type)
                     from aclexplode(d.defaclacl) x left join pg_roles r on r.oid = x.grantee), ''), 1
    from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace
   where coalesce(n.nspname,'regulatory') in ('regulatory','public')
  union all
  -- role attributes and memberships relevant to authorization
  select 'role_attr', r.rolname, r.rolcanlogin::text||r.rolbypassrls::text||r.rolsuper::text||r.rolinherit::text, 1
    from pg_roles r where r.rolname in ('anon','authenticated','service_role','authenticator')
  union all
  select 'role_member', g.rolname||'<-'||m.rolname, 'member', 1
    from pg_auth_members am join pg_roles g on g.oid = am.roleid join pg_roles m on m.oid = am.member
   where g.rolname in ('anon','authenticated','service_role','authenticator') or m.rolname in ('anon','authenticated','service_role','authenticator')
) q
order by 1, 2
