-- Restore exact pre-change ACL (service_role inherits EXECUTE from PUBLIC).
GRANT EXECUTE ON FUNCTION lab.fn_validate_current_active_spec(text,bigint,bigint) TO PUBLIC;
REVOKE EXECUTE ON FUNCTION lab.fn_validate_current_active_spec(text,bigint,bigint) FROM service_role;
