-- monitor_ro must have no usable login until least-privilege acceptance (inherited PUBLIC grants on schema net are unresolved:
-- see docs/db-stability-2026-12/SECURITY_PG_NET_AND_LAB_AUDIT.md). NOLOGIN makes any credential unusable regardless of password state
-- (pg_roles.rolpassword is always masked, so "no password" cannot be proven from SQL). Re-enable later: ALTER ROLE monitor_ro LOGIN;
ALTER ROLE monitor_ro NOLOGIN;
