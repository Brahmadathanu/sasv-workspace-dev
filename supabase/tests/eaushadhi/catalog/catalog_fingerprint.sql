-- READ-ONLY catalog fingerprint. Run unchanged against (a) production via a SELECT-only session and (b) the faithful local
-- catalog; the two outputs must be identical for every row. No data is read: only pg_catalog metadata.
-- One row per object: kind | object | md5 | n.   Schema qualifiers, owners and sequence names are normalised away.
with t(sch, rel) as (values
 ('regulatory','audit_event'),('regulatory','controlled_term'),('regulatory','controlled_term_alias'),('regulatory','document_asset'),
 ('regulatory','eaushadhi_composition_run'),('regulatory','eaushadhi_composition_stage'),('regulatory','eaushadhi_line_review'),
 ('regulatory','eaushadhi_portal_entry_gate'),('regulatory','eaushadhi_product_action_review'),('regulatory','eaushadhi_product_classification_review'),
 ('regulatory','eaushadhi_product_review'),('regulatory','eaushadhi_product_workflow'),('regulatory','eaushadhi_qc_evidence_binding'),
 ('regulatory','eaushadhi_qc_lab_basis'),('regulatory','eaushadhi_qc_fact_acceptance'),('regulatory','eaushadhi_qc_report_reservation'),('regulatory','eaushadhi_qc_report_event'),('regulatory','eaushadhi_qc_evidence_supersession'),('regulatory','eaushadhi_qc_prep_run'),('regulatory','eaushadhi_qc_preparation'),('regulatory','eaushadhi_qc_stage'),
 ('regulatory','eaushadhi_role_grant'),('regulatory','eaushadhi_worker_run'),('regulatory','formulation_version'),('regulatory','portal_option'),
 ('regulatory','product_controlled_declaration'),('regulatory','product_document'),('regulatory','product_dossier'),('regulatory','product_pharmacological_action'),
 ('regulatory','reconciliation_issue'),('regulatory','source_composition_line'),('regulatory','source_product_resolution'),('regulatory','term_portal_mapping'),
 ('public','products'),('public','user_permissions_canonical')),
c as (select t.sch, t.rel, c.oid, c.relrowsecurity, c.relforcerowsecurity from t join pg_namespace n on n.nspname = t.sch join pg_class c on c.relnamespace = n.oid and c.relname = t.rel),
norm(x) as (select 1)
select kind, obj, md5(coalesce(v, '')) as h, n from (
  -- columns: name, type, nullability, default (sequence names normalised), generated/identity
  select 'columns' kind, rel obj, string_agg(a.attname||':'||format_type(a.atttypid, a.atttypmod)||':'||a.attnotnull::text||':'||
      coalesce(regexp_replace(pg_get_expr(d.adbin, d.adrelid), 'nextval\(''[^'']*''::regclass\)', 'nextval()', 'g'), '')||':'||a.attidentity::text||a.attgenerated::text, '|' order by a.attname) v, count(*) n
    from c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum group by rel
  union all
  select 'constraints', rel, string_agg(co.conname||':'||co.contype::text||':'||regexp_replace(pg_get_constraintdef(co.oid), '\m(regulatory|public|auth)\.', '', 'g'), '|' order by co.conname), count(*)
    from c join pg_constraint co on co.conrelid = c.oid
   where co.contype <> 'f' or exists (select 1 from c c2 where c2.oid = co.confrelid) group by rel
  union all
  select 'indexes', rel, string_agg(regexp_replace(pg_get_indexdef(i.indexrelid), '\m(regulatory|public)\.', '', 'g'), '|' order by i.indexrelid::regclass::text), count(*)
    from c join pg_index i on i.indrelid = c.oid group by rel
  union all
  select 'triggers', rel, string_agg(regexp_replace(pg_get_triggerdef(tg.oid), '\m(regulatory|public)\.', '', 'g'), '|' order by tg.tgname), count(*)
    from c join pg_trigger tg on tg.tgrelid = c.oid and not tg.tgisinternal group by rel
  union all
  select 'grants', rel, string_agg(coalesce(nullif(g.grantee_name, ''), 'PUBLIC')||'='||g.priv, '|' order by g.grantee_name, g.priv), count(*)
    from c join lateral (select coalesce(r.rolname, '') grantee_name, x.privilege_type priv from aclexplode((select relacl from pg_class where oid = c.oid)) x
                           left join pg_roles r on r.oid = x.grantee where coalesce(r.rolname,'') in ('anon','authenticated','service_role','') ) g on true group by rel
  union all
  select 'rls', rel, c.relrowsecurity::text||c.relforcerowsecurity::text||coalesce((select string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||coalesce(pg_get_expr(p.polqual, p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck, p.polrelid),'')||':'||
        (select string_agg(coalesce(r.rolname,'PUBLIC'), ',' order by r.rolname) from unnest(p.polroles) o(oid) left join pg_roles r on r.oid = o.oid), '|' order by p.polname) from pg_policy p where p.polrelid = c.oid), ''), 1
    from c
) q
union all
-- views
select 'view', v.sch||'.'||v.rel, md5(regexp_replace(pg_get_viewdef((v.sch||'.'||v.rel)::regclass, true), '\m(regulatory|public)\.', '', 'g')), 1
  from (values ('regulatory','licensed_product_scope'),('regulatory','v_product_dossier_readiness'),('public','v_product_details')) v(sch, rel)
  where to_regclass(v.sch||'.'||v.rel) is not null
union all
-- functions (identity arguments + normalised body hash); only e-Aushadhi governance / readiness dependencies
select 'function', n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
       md5(regexp_replace(pg_get_functiondef(p.oid), '\m(regulatory|public)\.', '', 'g')||p.prosecdef::text||coalesce(array_to_string(p.proconfig, ','), '')), 1
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('regulatory','public') and p.prokind = 'f'
   and p.proname in ('eaushadhi_qc_readiness_v1','eaushadhi_has_role_v1','eaushadhi_four_eyes_check_v1','eaushadhi_review_content_v1','eaushadhi_four_eyes_guard','eaushadhi_saver_track',
        'eaushadhi_portal_entry_enabled_v1','eaushadhi_portal_entry_require_v1','rpc_eaushadhi_require_permission','eaushadhi_worker_content_hash','normalize_controlled_term_alias','trg_audit_row',
        'eaushadhi_four_eyes_action_guard','eaushadhi_action_saver_track','eaushadhi_qc_evidence_recheck_v1','eaushadhi_qc_fact_evidence_reasons_v1','trg_set_updated_at')
order by 1, 2
