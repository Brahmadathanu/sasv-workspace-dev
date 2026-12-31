-- An unclear Composition save may be closed as not saved when the portal's full list shows the line is missing.
do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.rpc_eaushadhi_composition_run_record_save(uuid,bigint,text,text,jsonb)'::regprocedure);
  n := replace(d, $a$if v_run.run_status<>'SAVE_ARMED' then$a$, $b$if v_run.run_status<>'SAVE_ARMED' and not (
       v_run.run_status='SAVE_AMBIGUOUS' and upper(coalesce(p_outcome,''))='REJECTED'
       and coalesce(p_save_evidence->>'reason','')='RECOVERY_COMPLETE_LIST_TARGET_ABSENT'
       and coalesce((p_save_evidence->>'coverageComplete')::boolean,false)
       and v_run.save_recorded_at < v_now - interval '2 minutes') then$b$);
  n := replace(n, $a$jsonb_build_object('run_status','SAVE_ARMED'),$a$, $b$jsonb_build_object('run_status',v_run.run_status),$b$);
  if position($c$v_run.run_status='SAVE_AMBIGUOUS'$c$ in n) = 0 then raise exception 'guard not replaced'; end if;
  execute n;
end $mig$;
