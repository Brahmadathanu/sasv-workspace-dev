-- After applying the lab correction: anon/PUBLIC/monitor_ro denied; authenticated, service_role, postgres allowed.
select 'L1 anon denied' chk, not has_function_privilege('anon','lab.fn_validate_current_active_spec(text,bigint,bigint)','EXECUTE') ok
union all select 'L2 authenticated allowed', has_function_privilege('authenticated','lab.fn_validate_current_active_spec(text,bigint,bigint)','EXECUTE')
union all select 'L3 service_role allowed', has_function_privilege('service_role','lab.fn_validate_current_active_spec(text,bigint,bigint)','EXECUTE')
union all select 'L4 monitor_ro denied', not has_function_privilege('monitor_ro','lab.fn_validate_current_active_spec(text,bigint,bigint)','EXECUTE');
