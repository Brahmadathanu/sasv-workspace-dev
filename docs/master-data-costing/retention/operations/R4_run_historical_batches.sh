#!/usr/bin/env bash
# The owner selects one historical run before invoking this script. Each call
# commits one bounded batch, and each invocation has a fixed maximum number of calls.
set -euo pipefail
if [[ $# -ne 3 || ! $1 =~ ^[1-9][0-9]{0,17}$ || ! $2 =~ ^[1-9][0-9]{0,4}$ || ! $3 =~ ^[1-9][0-9]{0,2}$ ]]; then
  echo 'Usage: bash R4_run_historical_batches.sh RUN_ID ROWS_PER_STEP MAX_STEPS' >&2
  exit 2
fi
run_id=$1
batch_rows=$2
max_steps=$3
(( batch_rows <= 20000 && max_steps <= 200 )) || exit 2
psql_exec=(psql -X -qAt -v ON_ERROR_STOP=1)
[[ $("${psql_exec[@]}" -c 'SELECT session_user') == sasv_retention_executor ]] || {
  echo 'A dedicated retention executor connection is required.' >&2
  exit 2
}
for ((step=1; step<=max_steps; step++)); do
  receipt=$("${psql_exec[@]}" -v run_id="$run_id" -v batch_rows="$batch_rows" <<'SQL'
SET lock_timeout='5s';
SET statement_timeout='60s';
SELECT costing_retention.purge_run_step(:'run_id'::bigint,:'batch_rows'::integer);
SQL
)
  printf '%s\n' "$receipt"
  done_flag=$(python3 -c 'import json,sys; j=json.load(sys.stdin); assert j["run"] == int(sys.argv[1]); assert isinstance(j["done"], bool); print(int(j["done"]))' "$run_id" <<<"$receipt")
  [[ "$done_flag" == 0 ]] || exit 0
done
echo 'Step budget reached. Review committed receipts before resuming the same run.' >&2
exit 75
