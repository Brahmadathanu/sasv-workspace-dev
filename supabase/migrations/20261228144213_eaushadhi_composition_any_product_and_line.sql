do $mig$
declare d text; fn text;
  pin constant text := 'restricted to Product 262';
begin
  foreach fn in array array['rpc_eaushadhi_composition_execution_preflight','rpc_eaushadhi_composition_run_arm','rpc_eaushadhi_composition_run_record_save','rpc_eaushadhi_composition_run_verify_row','rpc_eaushadhi_composition_stage_mark_portal_verified'] loop
    select pg_get_functiondef(oid) into strict d from pg_proc where proname = fn and pronamespace = 'public'::regnamespace;
    d := regexp_replace(d, '\n[ \t]*if (p_product_id|v_run\.product_id) ?<> ?262 then\s+raise exception [^;]*;[^;]*?end if;', '');
    if position(pin in d) > 0 and fn <> 'rpc_eaushadhi_composition_run_arm' then raise exception 'product restriction not removed in %', fn; end if;
    if fn = 'rpc_eaushadhi_composition_execution_preflight' then
      d := regexp_replace(d, '''phase2_line_931'',jsonb_build_object\(.*?\),\s*''active_run''',
        '''line_gate'',jsonb_build_object(''server_gate_ready'',' || chr(10) ||
        '      v_workflow.review_status=''VERIFIED''' || chr(10) ||
        '      and nullif(btrim(coalesce(v_workflow.portal_product_ref,'''')),'''') is not null' || chr(10) ||
        '      and not v_active_run_exists' || chr(10) ||
        '      and not coalesce(v_stage_found and v_stage.stage_status=''PORTAL_VERIFIED'' and v_stage.content_hash=v_snapshot->>''content_hash'', false)' || chr(10) ||
        '    ),' || chr(10) || '    ''active_run''');
      d := regexp_replace(d, '\n  select exists \(\s*select 1\s+from regulatory\.eaushadhi_composition_run r\s+where r\.product_id=p_product_id\s+and r\.target_source_composition_line_id=930.*?into v_predecessor_verified;', '');
      d := replace(d, 'v_predecessor_verified boolean := false;', '');
      if position('line_gate' in d) = 0 or d ~ '\m(930|931)\M' then raise exception 'preflight not rewritten'; end if;
    end if;
    if fn = 'rpc_eaushadhi_composition_run_arm' then
      d := regexp_replace(d, '\n  if p_target_source_composition_line_id <> 931 then.*?end if;', '');
      d := regexp_replace(d, '\n  if \(v_snapshot->>''governed_line_count''\)::integer <> 3 then.*?end if;', '');
      d := regexp_replace(d, '(message=''Stale workflow row version'';\s+end if;)',
        '\1' || chr(10) || '  if v_workflow.review_status<>''VERIFIED'' then' || chr(10) ||
        '    raise exception using errcode=''55000'', message=''Product must be internally VERIFIED before Composition entry'';' || chr(10) || '  end if;');
      d := regexp_replace(d, '\n  if v_match_ids is distinct from array\[929,930\]::bigint\[\].*?end if;',
        chr(10) || '  if v_missing_count<1 or (p_planner_report->>''portalCount'')::integer<>v_match_count then' || chr(10) ||
        '    raise exception using errcode=''55000'', message=''Every portal row must be one approved line, with at least one line still missing'';' || chr(10) || '  end if;');
      d := regexp_replace(d, '\n  if not found then\s+raise exception using errcode=''55000'', message=''Controlled Phase 2 requires an existing Composition stage'';.*?message=''Controlled Phase 2 stage authority is not satisfied'';\s+end if;',
        chr(10) || '  if not found then' || chr(10) ||
        '    if p_expected_stage_row_version is not null then' || chr(10) ||
        '      raise exception using errcode=''40001'', message=''Stale Composition stage row version'';' || chr(10) || '    end if;' || chr(10) ||
        '    insert into regulatory.eaushadhi_composition_stage(product_id,stage_status,governed_line_count,portal_match_count,created_by,updated_by)' || chr(10) ||
        '    values (p_product_id,''NOT_STARTED'',(v_snapshot->>''governed_line_count'')::integer,v_match_count,v_actor,v_actor)' || chr(10) ||
        '    returning * into v_stage;' || chr(10) ||
        '  else' || chr(10) ||
        '    if p_expected_stage_row_version is null or v_stage.row_version is distinct from p_expected_stage_row_version then' || chr(10) ||
        '      raise exception using errcode=''40001'', message=''Stale Composition stage row version'';' || chr(10) || '    end if;' || chr(10) ||
        '    if v_stage.stage_status=''PORTAL_VERIFIED'' and v_stage.content_hash=p_expected_content_hash then' || chr(10) ||
        '      raise exception using errcode=''55000'', message=''This Composition is already portal verified'';' || chr(10) || '    end if;' || chr(10) ||
        '  end if;');
      d := regexp_replace(d, '\n  if not exists \(\s*select 1\s+from regulatory\.eaushadhi_composition_run r\s+where r\.product_id=p_product_id\s+and r\.target_source_composition_line_id=930.*?predecessor evidence'';\s+end if;', '');
      d := regexp_replace(d, '\n\s*''predecessor_source_composition_line_id'',930,', '', 'g');
      d := replace(d, 'CONTROLLED_PHASE_2', 'LINE_ENTRY');
      if position(pin in d) > 0 or d ~ '\m(929|930|931)\M' or position('insert into regulatory.eaushadhi_composition_stage' in d) = 0 or position('internally VERIFIED' in d) = 0 or position('at least one line still missing' in d) = 0 then raise exception 'run_arm not rewritten'; end if;
    end if;
    execute d;
  end loop;
end $mig$;
