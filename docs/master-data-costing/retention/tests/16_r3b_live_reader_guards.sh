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
pattern = rb"^-- (\w+\.\w+)\((.*?)\); owner=postgres; acl=\{([^}]+)\}; md5=([a-f0-9]{32})\n(CREATE OR REPLACE FUNCTION .*?^\$function\$;)\n"
definitions = list(re.finditer(pattern, capture, re.M | re.S))
assert len(definitions) == 21, len(definitions)
print("BEGIN; SET LOCAL check_function_bodies=off;")
for definition in definitions:
    name, arguments, acl, digest, sql = definition.groups()
    name, arguments, digest = (s.decode() for s in (name, arguments, digest))
    if name.startswith("public."):
        # Remove the abbreviated fixture overload before loading the catalog signature.
        print(f"DROP FUNCTION IF EXISTS {name}(date,date,bigint);")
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
