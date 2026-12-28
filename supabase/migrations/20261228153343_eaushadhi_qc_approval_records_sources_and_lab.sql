do $mig$
declare d text; n text;
begin
  select pg_get_functiondef(oid) into strict d from pg_proc where proname='eaushadhi_qc_preparation_verify_v2' and pronamespace='regulatory'::regnamespace;
  n := replace(d, 'p_actor, v_binding);', $add$p_actor, v_binding);
  insert into regulatory.eaushadhi_qc_fact_acceptance(binding_id, preparation_id, fact_key, basis_category, basis_note, attested, accepted_by)
  select v_binding, v_row.preparation_id, f.key,
         case when f.key='study_start_date' then 'OPERATOR_DERIVATION' else 'OPERATOR_DETERMINATION' end,
         btrim(f.value->>'evidence_note'), true, p_actor
    from jsonb_each(p_fact_evidence) f
   where not (f.value->>'supported_by_report')::boolean;
  if coalesce(v_row.draft_payload->>'quality_control_mode','')='OUT'
     and btrim(coalesce(v_row.draft_payload->>'source_report_issuer',''))<>''
     and exists(select 1 from regulatory.portal_option o where o.portal_code='E_AUSHADHI' and o.domain_code='QC_LABORATORY'
                 and o.is_active and btrim(o.label)=btrim(v_row.draft_payload->>'portal_laboratory_candidate')) then
    select l.lab_basis_id into v_head from regulatory.eaushadhi_qc_lab_basis l
     where l.preparation_id=v_row.preparation_id
       and not exists(select 1 from regulatory.eaushadhi_qc_lab_basis s where s.supersedes_lab_basis_id=l.lab_basis_id)
     order by l.lab_basis_id desc limit 1;
    perform regulatory.eaushadhi_qc_lab_decision_record_v1(v_row.preparation_id, v_row.row_version,
      case when v_head is null then 'INITIAL' else 'REPLACEMENT' end, v_head, 'CROSS_LABORATORY_TIE_UP',
      'Approval of the QC study', null,
      'Laboratory chosen on the study and approved with it; legal identity not verified', true, p_actor);
  end if;$add$);
  if n = d then raise exception 'approval step not added'; end if;
  n := replace(n, 'v_req jsonb;', 'v_req jsonb; v_head bigint;');
  if position('v_head bigint;' in n) = 0 then raise exception 'variable not added'; end if;
  execute n;
  select pg_get_functiondef(oid) into strict d from pg_proc where proname='eaushadhi_qc_readiness_study_v1' and pronamespace='regulatory'::regnamespace;
  n := regexp_replace(d, '\n[ \t]*v_reasons := array_append\(v_reasons, ''FACT_SELF_ACCEPTED_''[^\n]*', '');
  if n = d then raise exception 'second-person rule not removed'; end if;
  execute n;
end $mig$;
