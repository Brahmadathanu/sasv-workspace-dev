#!/usr/bin/env bash
# Run on the isolated PG17 fixture after 01/02. Use catalog-captured function bodies.
set -euo pipefail
test "$PGDATABASE" = retention_r3b_live_fixture
psql -X -q -v ON_ERROR_STOP=1 -f ../candidates/R3_run_detail_availability.sql \
  -f ../candidates/R3B_exact_run_read_guards_and_verification.sql
python3 - <<'PY' | psql -X -q -v ON_ERROR_STOP=1
import re
from pathlib import Path

capture = Path("../evidence/R3B_PRE_INSTALL_RECOVERY_20261201.sql").read_bytes()
pattern = rb"^-- (\w+\.\w+)\((.*?)\); owner=postgres; acl=\{([^}]+)\}; md5=([a-f0-9]{32})\n(CREATE OR REPLACE FUNCTION .*?\$function\$;)\n"
definitions = list(re.finditer(pattern, capture, re.M | re.S))
assert len(definitions) == 21, len(definitions)
print("BEGIN; SET LOCAL check_function_bodies=off;")
print("CREATE TABLE costing.production_route_candidate_policy(id bigint);")
for definition in definitions:
    name, arguments, acl, digest, sql = definition.groups()
    name, arguments, digest = (s.decode() for s in (name, arguments, digest))
    # Hex transport preserves CRLF inside pg_proc.prosrc.
    print(f"DO $$ BEGIN EXECUTE convert_from(decode('{sql.hex()}','hex'),'UTF8'); END $$;")
    print(f"REVOKE ALL ON FUNCTION {name}({arguments}) FROM PUBLIC,anon,authenticated,service_role;")
    for entry in acl.decode().split(","):
        role, privilege = entry.split("=")
        assert role in {"postgres", "authenticated", "service_role"} and privilege == "X/postgres"
        print(f"GRANT EXECUTE ON FUNCTION {name}({arguments}) TO {role};")
    signature = name + "(" + ",".join(arg.split(" ", 1)[1] for arg in arguments.split(", ")) + ")"
    print(f"DO $$ BEGIN ASSERT md5(pg_get_functiondef('{signature}'::regprocedure)) = '{digest}', '{name} replay drift'; END $$;")
print("COMMIT;")
PY
psql -X -q -v ON_ERROR_STOP=1 \
  -f ../candidates/R3B_LIVE_MANIFEST_PINS.sql \
  -f ../candidates/R3B_LIVE_READER_GUARDS_CORRECTION.sql \
  -f 16_r3b_live_reader_behavior.sql
psql -X -q -v ON_ERROR_STOP=1 -f ../evidence/R3B_PRE_INSTALL_RECOVERY_20261201.sql
psql -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM costing_retention.read_guard_receipt WHERE outcome='INSTALLED')=20;
 ASSERT (SELECT count(*) FROM costing_retention.read_guard_receipt WHERE outcome='ROLLED_BACK')=20;
 ASSERT (SELECT count(*) FROM costing_retention.read_guard_manifest)=18;
 ASSERT to_regprocedure('public.rpc_assert_regional_run_details(bigint)') IS NULL;
END $$;
\echo PASS 16_r3b_live_reader_rollback
SQL
python3 - <<'PY' | psql -X -q -v ON_ERROR_STOP=1
from pathlib import Path
import re

# Replay the installer against projection shapes and ACLs, with fixture-specific
# fingerprints. The production definitions depend on costing domains outside
# this fixture and are captured separately as a byte-identifiable rollback.
installer = Path("../candidates/R3C_LIVE_EXACT_PROJECTION_GUARDS.sql").read_text()
pins = re.findall(r"\('(v_costing_[a-z_]+)','([a-f0-9]{32})'\)", installer)
assert len(pins) == 4
print("""
CREATE TABLE t.projection_rows(refresh_run_id bigint, payload text);
INSERT INTO t.projection_rows VALUES (122,'retained'),(80,'purged'),(150,'partial'),(NULL,'period-free');
GRANT SELECT ON t.projection_rows TO authenticated;
UPDATE costing.costing_run_retention_ledger SET detail_state='PURGE_IN_PROGRESS' WHERE refresh_run_id IN (80,150);
UPDATE costing.costing_run_retention_ledger SET detail_state='DETAILS_PURGED',
  details_purged_at=now(),purge_receipt_id=gen_random_uuid(),verification_digest='fixture'
WHERE refresh_run_id=80;
SET search_path=pg_catalog;
""")
installer = installer.replace("%", "%%")
for i, (name, pin) in enumerate(pins):
    invoker = "WITH (security_invoker=true)" if name.endswith("_by_run") else ""
    print(f"""CREATE VIEW public.{name} {invoker} AS
 SELECT * FROM t.projection_rows WHERE (SELECT auth.uid()) IS NOT NULL;
 REVOKE ALL ON public.{name} FROM PUBLIC,anon;
 GRANT SELECT ON public.{name} TO authenticated,service_role;
 SELECT md5(pg_get_viewdef('public.{name}'::regclass)) AS pin_{i} \\gset
""")
    installer = installer.replace(f"'{pin}'", "%L")
# psql does not interpolate variables inside dollar-quoted DO bodies.
arguments = ", ".join(f":'pin_{i}'" for i in range(len(pins)))
print(f"SELECT format($installer$\n{installer}$installer$, {arguments}) \\gexec")
print("""
RESET search_path;
SELECT t.as_user('00000000-0000-0000-0000-000000000001');
SET ROLE authenticated;
DO $$ BEGIN
 ASSERT NOT has_schema_privilege(current_user,'costing_retention','USAGE');
 PERFORM t.fails('SELECT costing_retention.fn_hidden_detail_runs()','permission denied');
""")
for name, _ in pins:
    print(f""" ASSERT (SELECT array_agg(payload ORDER BY payload) FROM public.{name})=ARRAY['period-free','retained'];
 ASSERT NOT EXISTS(SELECT 1 FROM public.{name} WHERE refresh_run_id IN (80,150));""")
print("""
END $$;
SELECT t.as_user('');
DO $$ BEGIN
 ASSERT NOT EXISTS(SELECT 1 FROM public.v_costing_pricing_printable_cost_sheet_lines);
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 PERFORM t.fails('SELECT * FROM public.v_costing_pricing_printable_cost_sheet_lines','permission denied');
END $$;
RESET ROLE;
\\echo PASS 16_r3c_exact_projections
""")
PY
