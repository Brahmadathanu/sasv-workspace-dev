#!/usr/bin/env bash
# Execute from a scheduled runner with a scoped pg_service.conf/password file.
# TSV columns: scenario, month from, month to, class ID, scope, method, PR id.
set -euo pipefail
umask 077
: "${PGSERVICE:?Set PGSERVICE to the disposable, refreshed planner clone}"
: "${PLANNER_PARITY_VIEWER:?Set PLANNER_PARITY_VIEWER to an existing PEC viewer UUID}"
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
commit=$(git -C "$script_dir" rev-parse HEAD)
manifest=${1:?Provide the scenario TSV}
evidence_dir=${2:?Provide a protected evidence directory}
stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$evidence_dir"
pending=$(mktemp -d "$evidence_dir/.capture-XXXXXXXX")
trap 'rm -r -- "$pending"' EXIT
count=0
while IFS=$'\t' read -r scenario first last class scope method pr; do
  [[ -n "$scenario" && "$scenario" != \#* ]] || continue
  [[ "$scenario" =~ ^[a-zA-Z0-9_-]+$ && "$pr" =~ ^[1-9][0-9]*$ ]]
  [[ ! -e "$pending/$scenario.json" ]]
  psql -Xq --set=ON_ERROR_STOP=1 --set=viewer="$PLANNER_PARITY_VIEWER" \
    --set=commit="$commit" --set=scenario="$scenario" --set=from_month="$first" \
    --set=to_month="$last" --set=class_id="$class" --set=scope="$scope" \
    --set=method="$method" --set=pr_id="$pr" \
    --file="$script_dir/PLANNER_PARITY_CAPTURE.sql" > "$pending/$scenario.json"
  test -s "$pending/$scenario.json"
  count=$((count+1))
done < "$manifest"
(( count > 0 ))
cp -- "$manifest" "$pending/scenarios.tsv"
(cd -- "$pending" && sha256sum scenarios.tsv ./*.json > SHA256SUMS)
mv -T -- "$pending" "$evidence_dir/$stamp"
trap - EXIT
