SET LOCAL lock_timeout='3s';
DO $g$ DECLARE f oid := to_regprocedure('lab.fn_validate_current_active_spec(text,bigint,bigint)'); BEGIN
IF f IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=f AND prosecdef AND pg_get_userbyid(proowner)='postgres' AND md5(pg_get_functiondef(oid))='1f05762b7bfab6714cf44128a44a20e1' AND proacl::text='{=X/postgres,postgres=X/postgres,authenticated=X/postgres}') THEN RAISE EXCEPTION 'Lab function preimage changed'; END IF;
END $g$;
REVOKE EXECUTE ON FUNCTION lab.fn_validate_current_active_spec(text,bigint,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lab.fn_validate_current_active_spec(text,bigint,bigint) TO authenticated, service_role;
DO $g$ DECLARE f oid := to_regprocedure('lab.fn_validate_current_active_spec(text,bigint,bigint)'); BEGIN
IF has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('monitor_ro',f,'EXECUTE') OR NOT has_function_privilege('authenticated',f,'EXECUTE') OR NOT has_function_privilege('service_role',f,'EXECUTE') OR NOT has_function_privilege('postgres',f,'EXECUTE') OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid=f AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN RAISE EXCEPTION 'Lab ACL postcondition failed'; END IF;
END $g$;
