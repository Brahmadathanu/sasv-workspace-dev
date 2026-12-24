#!/usr/bin/env bash
# IND final correction (#641): offline verification of the merge sequence.  Run from the repository root with full history (git fetch origin).
# 1. migrations: every migration newer than the last one on main is either in the pinned production ledger (already applied: it must never be applied again) or is the ONE new migration;
# 2. the correction commits (everything after the deployed package, DEPLOYED_BASE) touch only: the final migration, scripts/ind-canonical-641, docs, the periodic-reporting workflow;
#    in particular NO agent (tools/), client (public/, src/), Electron or package file and no other workflow, so merging them cannot deliver agent or client changes;
# 3. no workflow applies migrations to a database (the only appliers are the manual, ledger-guarded procedures of the runbook);
# 4. packaging: the Electron build excludes tools/, supabase/, scripts/ and docs/.
set -euo pipefail
BASE_REF="${BASE_REF:-origin/main}"; HEAD_REF="${HEAD_REF:-HEAD}"; DEPLOYED_BASE="${DEPLOYED_BASE:-3649b2cd}"
HERE="$(cd "$(dirname "$0")" && pwd)"; cd "$HERE/../.."
NEW=20261224100000; fail=0
echo "== 1. migrations on $HEAD_REF that are not on $BASE_REF"
for f in $(git diff --name-only --diff-filter=A "$BASE_REF"..."$HEAD_REF" -- supabase/migrations); do
  v="$(basename "$f" | cut -d_ -f1)"
  if grep -qx "$v" "$HERE/ind-final-641-deployed-ledger.txt"; then echo "   $v already applied in production (never re-applied)"
  elif [ "$v" = "$NEW" ]; then echo "   $v is the one new migration"
  else echo "   UNEXPECTED $v"; fail=1; fi
done
git diff --name-only --diff-filter=MDR "$BASE_REF"..."$HEAD_REF" -- supabase/migrations | grep . && { echo "   an existing migration was modified, deleted or renamed"; fail=1; } || true
echo "== 2. files changed by the correction commits ($DEPLOYED_BASE..$HEAD_REF)"
git cat-file -e "$DEPLOYED_BASE^{commit}" || { echo "   DEPLOYED_BASE not found: fetch the full history"; exit 1; }
bad="$(git diff --name-only "$DEPLOYED_BASE".."$HEAD_REF" | grep -v -E '^(docs/|scripts/ind-canonical-641/|supabase/migrations/20261224100000_ind_final_planning_correction_641\.sql$|\.github/workflows/periodic-reporting\.yml$)' || true)"
[ -z "$bad" ] && echo "   only the migration, scripts/ind-canonical-641, docs and the periodic-reporting workflow" || { echo "   OUTSIDE THE ALLOWED PATHS:"; echo "$bad" | sed 's/^/     /'; fail=1; }
echo "== 3. workflows that apply migrations"
if grep -l -E 'supabase (db push|migration up)|apply_migration|supabase_migrations' .github/workflows/*.yml 2>/dev/null; then fail=1; else echo "   none"; fi
echo "== 4. Electron packaging excludes"
for x in 'tools/\*\*' 'supabase/\*\*' 'scripts/\*\*' 'docs/\*\*'; do grep -q "\"!$x\"" package.json && echo "   !$x" || { echo "   MISSING exclusion $x"; fail=1; }; done
[ $fail = 0 ] && echo MERGE_SEQUENCE_VERIFIED || { echo MERGE_SEQUENCE_NOT_VERIFIED; exit 1; }
