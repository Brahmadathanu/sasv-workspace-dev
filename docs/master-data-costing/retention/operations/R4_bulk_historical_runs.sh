#!/usr/bin/env bash
# Owner approval covers every ID in the manifest. Execution remains disabled
# globally. A failed, interrupted or incomplete ID stops the script.
set -euo pipefail
[[ $# -eq 2 ]] || { echo 'Usage: bash R4_bulk_historical_runs.sh APPROVED_RUN_ID_FILE RECEIPT_DIRECTORY' >&2; exit 2; }
: "${RETENTION_OWNER_SERVICE:?}" "${RETENTION_EXECUTOR_SERVICE:?}"
here=$(cd -- "$(dirname -- "$0")" && pwd)
manifest=$1
receipt_dir=$2
mapfile -t runs < "$manifest"
(( ${#runs[@]} > 0 )) || exit 2
declare -A seen
for run in "${runs[@]}"; do
  [[ "$run" =~ ^[1-9][0-9]{0,17}$ && ! ${seen[$run]+present} ]] || exit 2
  seen[$run]=1
done
mkdir -- "$receipt_dir"
owner=(psql "service=$RETENTION_OWNER_SERVICE" -X -v ON_ERROR_STOP=1)
"${owner[@]}" -f "$here/R4_verify_protected_runs.sql" > "$receipt_dir/protected-before.txt"
for run in "${runs[@]}"; do
  "${owner[@]}" -v run_id="$run" -f "$here/R4_verify_historical_run.sql" > "$receipt_dir/run-$run-before.txt"
  "${owner[@]}" -v run_id="$run" -f "$here/R4_select_historical_run.sql"
  PGSERVICE="$RETENTION_EXECUTOR_SERVICE" bash "$here/R4_run_historical_batches.sh" "$run" 5000 50 |
    tee "$receipt_dir/run-$run-steps.jsonl"
  "${owner[@]}" -v run_id="$run" -f "$here/R4_assert_final_receipt.sql"
  "${owner[@]}" -v run_id="$run" -f "$here/R4_verify_historical_run.sql" > "$receipt_dir/run-$run-after.txt"
  "${owner[@]}" -f "$here/R4_verify_protected_runs.sql" > "$receipt_dir/protected-after-$run.txt"
  cmp "$receipt_dir/protected-before.txt" "$receipt_dir/protected-after-$run.txt"
  "${owner[@]}" -v run_id="$run" -f "$here/R4_release_historical_run.sql"
done
