do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('regulatory.eaushadhi_portal_save_authorize_v1'::regproc);
  n := regexp_replace(d, '  if p_actor = v_pr\.saved_for_review_by[^\n]*then\n    raise exception[^\n]*FOUR_EYES_SAME_PERSON[^\n]*\n[^\n]*end if;\n', '');
  if n = d then raise exception 'different-person rule not found'; end if;
  execute n;
end $mig$;
