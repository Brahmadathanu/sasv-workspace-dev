#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../../.."
fixture=supabase/tests/mis_g7/debtor_kyc
scratch=$(mktemp -d)
container="sasv-debtor-kyc-final-$$"

if [[ -n ${PG_BIN:-} ]]; then
  trap '"$PG_BIN/pg_ctl" -D "$scratch/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT
  "$PG_BIN/initdb" -D "$scratch/data" -A trust -U postgres --no-sync >/dev/null
  "$PG_BIN/pg_ctl" -D "$scratch/data" -l "$scratch/postgres.log" \
    -o "-k $scratch -c listen_addresses=''" start >/dev/null
  pg() { "$PG_BIN/psql" -h "$scratch" -X -U postgres -v ON_ERROR_STOP=1 "$@"; }
else
  trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT
  docker run -d --name "$container" -e POSTGRES_HOST_AUTH_METHOD=trust "${KYCPG_IMAGE:-postgres:17.4}" >/dev/null
  for ((attempt=0; attempt<80; attempt++)); do
    if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
    sleep .25
  done
  pg() { docker exec -i "$container" psql -X -U postgres -v ON_ERROR_STOP=1 "$@"; }
fi

pg -Atqc 'SELECT version()'
pg -q -f - < "$fixture/baseline.sql"
pg -q -f - < supabase/migrations/20261127144051_ei_r8_finance_ageing.sql
pg -q -f - < "$fixture/capture.sql"
for version in 20261128084946 20261128153420 20261129081907 20261129082939 20261129085156; do
  pg -q -1 -f - < supabase/migrations/"$version"_*.sql
done

# The fixture isolates Debtor KYC from other EI lenses. Load the production
# capability-checking require helper from the access-governance migration.
sed -n '/^CREATE OR REPLACE FUNCTION app_private.ei_debtor_require(/,/^\$\$;/p' \
  supabase/migrations/20261129104045_ei_r8_access_governance.sql | pg -q -f -
pg -q -f - < "$fixture/server_final_catalogue.sql"
for attempt in 1 2; do
  pg -q -1 -f - < supabase/migrations/20261212150000_debtor_kyc_live_contract_snapshot.sql
  pg -q -1 -f - < supabase/migrations/20261212151000_debtor_kyc_module_registration.sql
done
sed -n '/^CREATE FUNCTION public.ei_capabilities()/,/^GRANT EXECUTE ON FUNCTION public.ei_capabilities()/p' \
  supabase/migrations/20261129104045_ei_r8_access_governance.sql | pg -q -f -
pg -q -f - <<'SQL'
SELECT fixture.check('snapshot leaves one 16-argument Finance register',
  (SELECT count(*)=1 AND min(pronargs)=16 FROM pg_proc
   WHERE pronamespace='public'::regnamespace AND proname='ei_debtor_register_page'));
SELECT fixture.check('snapshot bodies match the verified normalized production hashes',
  (SELECT md5(prosrc)='ade4462f3b34ccb196cb51c1ec729eb7' FROM pg_proc
   WHERE pronamespace='public'::regnamespace AND proname='ei_debtor_register_page') AND
  (SELECT md5(prosrc)='8a1b0d4ba7f03e06273816b6821f0c1f' FROM pg_proc
   WHERE pronamespace='app_private'::regnamespace AND proname='ei_has_capability'));
SELECT fixture.check('module registration is idempotent',
  (SELECT count(*)=1 FROM public.app_modules WHERE module_key='debtor-kyc') AND
  (SELECT count(*)=2 FROM public.app_module_clients WHERE module_key='debtor-kyc'));
SQL
pg -q -1 -f - < supabase/migrations/20261213044532_debtor_kyc_server_final.sql
pg -q -f - < "$fixture/server_final.sql"
sed -n '/^REVOKE SELECT (debtor_id,lifecycle_status) ON public.ei_debtor_kyc/p' \
  supabase/migrations/20261129104045_ei_r8_access_governance.sql | pg -q -f -
pg -q -f - < "$fixture/closure_acceptance.sql"

pg -q -f - <<'SQL'
INSERT INTO public.user_permissions_canonical VALUES
  ('00000000-0000-0000-0000-000000000013','module:debtor-kyc',true,true),
  ('00000000-0000-0000-0000-000000000013','role:ei-debtor-identity',true,true);
SQL
pg -Atq -f - > "$scratch/first.log" 2>&1 <<'SQL' &
SET application_name='kyc-final-primary';
SELECT fixture.claim(13);
SET ROLE authenticated;
BEGIN;
SELECT public.ei_debtor_create('Concurrent registration','first session')->>'status';
SELECT pg_sleep(2);
COMMIT;
SQL
first=$!
for ((attempt=0; attempt<50; attempt++)); do
  if [[ $(pg -Atqc "SELECT count(*) FROM pg_stat_activity WHERE application_name='kyc-final-primary' AND wait_event='PgSleep'") == 1 ]]; then
    break
  fi
  sleep .025
done
[[ $attempt -lt 50 ]]
second=$(pg -Atq -f - <<'SQL'
SELECT fixture.claim(13);
SET ROLE authenticated;
SELECT public.ei_debtor_create(' CONCURRENT REGISTRATION ','second session')->>'status';
SQL
)
wait "$first"
grep -qx 'created' "$scratch/first.log"
[[ $second == *duplicate ]]
pg -q -c "SELECT fixture.check('concurrent registrations create one identity',
  (SELECT count(*)=1 FROM public.ei_debtor WHERE lower(canonical_name)='concurrent registration'))"
