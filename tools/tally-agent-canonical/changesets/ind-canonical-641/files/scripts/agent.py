# D:\tally-agent\scripts\agent.py
#!/usr/bin/env python3
import time
# add near your other imports
import os
import sys
import subprocess
import re
from pathlib import Path

PROJECT_ROOT = r"D:\tally-agent"   # <- your canonical repo
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

# Optional: prove which root we’re using
print("AGENT sys.path[0] =", sys.path[0])

# Diagnostic: log which agent file is running (after log is imported below)

# where your forecast scripts live
FORECAST_DIR = r"C:\sasv-forecast"
# use the venv python that has statsmodels/supabase installed
FORECAST_PY  = r"C:\sasv-forecast\.venv\Scripts\python.exe"

# your script files
BASELINE_SCRIPT  = "run_baseline_forecast.py"
LLT_SCRIPT       = "run_llt_forecast.py"
SEASONAL_SCRIPT  = "run_seasonal_forecast.py"

from .common import supa, log, utc_now_iso, HOST
from .tally_fetch_generic import (
    fetch_and_upload,
    _resolve_template_path,
    LocalTemplateUnavailableError,
)
from .parse_stock import parse_and_load
from .parse_rm_stock_snapshot import parse_and_load_rm_snapshot, parse_and_load_rm_rms_snapshot
from .parse_rm_inward_snapshot import parse_and_load_rm_inward_snapshot
from .parse_plm_stock_snapshot import parse_and_load_plm_snapshot
from .parse_ind_stock_snapshot import parse_and_load_ind_snapshot
from .parse_purchase_orders import parse_and_load_purchase_orders
from .parse_group_outstanding import parse_and_load_group_outstanding
from .parse_expenses_snapshot import parse_and_load_expenses_snapshot
from .parse_monthly_group_summary import parse_and_load_monthly_group_summary
from .parse_fg_transfer_snapshot import (
    handle_job as handle_fg_transfer_snapshot_job,
    handle_chunk_job as handle_fg_transfer_chunk_job,
    finalize_fg_transfer_snapshot as finalize_fg_transfer_snapshot_job,
)
from .vreg_sales_job import upsert_vreg_sales
from .parse_ind_monthly_consumption import parse_and_load_ind_monthly
from .ind_acquisition import RETIRED_JOB_TYPES
from .parse_rm_pm_issues import upsert_rm_pm_issues
from .vreg_purchases_job import upsert_vreg_purchases
from .fetch_vreg_local import handle_fetch_vreg_local
from .fetch_xml_guard import run_xml_fetch_guarded
from .tally_source_validate import TallySourceValidationError

# import the whole vreg module so we can log its file path
from . import vreg_sales_job as vreg_mod

try:
    log(f"Using vreg module at: {vreg_mod.__file__}")
except Exception:
    pass

try:
    log(f"Using agent.py at: {__file__}")
except Exception:
    pass

AGENT_VER = "v5.14-ind641"  # label for heartbeats/logs (must equal ind_acquisition.IND_AGENT_VERSION)
MAX_RETRIES = 5             # total attempts before marking 'error'
BACKOFF_MINUTES = 10        # wait before re-queueing on failure
POST_FETCH_SLEEP_SECONDS = 2  # gentle throttle so Tally isn't hammered
# Minutes to consider an in_progress job stale and eligible for recovery
STALE_JOB_RECOVERY_MINUTES = 90

GOVERNED_VREG_UPSERT_TYPES = frozenset({
    "UPSERT_VREG_SALES",
    "UPSERT_VREG_PURCHASES",
    "UPSERT_RM_PM_ISSUES",
})
# PARSE_* jobs that may carry params.source_key dependent on FETCH_XML.save_key
SOURCE_KEY_PARSER_TYPES = frozenset({
    "PARSE_STOCK",
    "PARSE_RM_STOCK_SNAPSHOT",
    "PARSE_RM_RMS_STOCK_SNAPSHOT",
    "PARSE_RM_INWARD_SNAPSHOT",
    "PARSE_PLM_STOCK_SNAPSHOT",
    "PARSE_IND_STOCK_SNAPSHOT",
    "PARSE_PURCHASE_ORDERS",
    "PARSE_GROUP_OUTSTANDING",
    "PARSE_EXPENSES_SNAPSHOT",
    "PARSE_MONTHLY_GROUP_SUMMARY",
    "PARSE_FG_TRANSFER_SNAPSHOT",
    "PARSE_FG_TRANSFER_CHUNK",
    "PARSE_IND_MONTHLY",
})
_RUN_TOKEN_RE = re.compile(r"\|run=([^|]+)")
_DEPENDENCY_PARAM_KEYS = (
    "dependency_status",
    "dependency_reason",
    "dependency_job_id",
    "dependency_checked_at",
)


class NonRetryableJobError(Exception):
    """Deterministic failure — do not burn the full retry budget."""
    pass


class DependencyNotReady(Exception):
    """Downstream waiting on current-run prerequisite (not an execution failure)."""

    def __init__(self, reason: str, dependency_job_id: str | None = None):
        self.reason = reason
        self.dependency_job_id = dependency_job_id
        super().__init__(reason)

def beat(sb, err=None):
    sb.table("agent_heartbeats").upsert({
        "hostname": HOST,
        "agent_ver": AGENT_VER,
        "last_seen_at": utc_now_iso(),
        "last_error": err
    }).execute()

from datetime import datetime, timezone, timedelta

def _now_ts():
    return datetime.now(timezone.utc)

def _parse_iso(ts: str):
    if not ts:
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except Exception:
        return None

def _eligible_not_before_filter_value() -> str:
    """UTC timestamptz literal for PostgREST (Z suffix avoids '+' URL issues)."""
    return _now_ts().isoformat(timespec="microseconds").replace("+00:00", "Z")


def fetch_job(sb):
    """
    Claim candidates: queued AND (not_before IS NULL OR not_before <= now)
    filtered in the database BEFORE LIMIT, then ordered by priority/created_at/id.
    """
    now_iso = _eligible_not_before_filter_value()
    res = (
        sb.table("etl_jobs")
        .select("*")
        .eq("status", "queued")
        .or_(f"not_before.is.null,not_before.lte.{now_iso}")
        .order("priority", desc=False)
        .order("created_at", desc=False)
        .order("id", desc=False)
        .limit(20)
        .execute()
    )
    rows = res.data or []
    if not rows:
        return None
    # The database enforces at most one in_progress FETCH_XML.  If a prior
    # fetch remains active (or was interrupted), never try to claim another
    # XML job and create an endless unique-constraint error loop.
    # Other job types remain available subject to their existing preflights.
    xml_active = sb.table("etl_jobs").select("id").eq(
        "status", "in_progress"
    ).eq("job_type", "FETCH_XML").limit(1).execute()
    if xml_active.data:
        for candidate in rows:
            if (candidate.get("job_type") or "").strip() != "FETCH_XML":
                return candidate
        # If the first page contains only XML jobs, request a fresh non-XML
        # candidate query so queued independent work is not starved.
        other = (sb.table("etl_jobs").select("*").eq("status", "queued")
            .neq("job_type", "FETCH_XML")
            .or_(f"not_before.is.null,not_before.lte.{now_iso}")
            .order("priority", desc=False).order("created_at", desc=False)
            .order("id", desc=False).limit(1).execute())
        return (other.data or [None])[0]
    return rows[0]

def mark_job(sb, job_id, **updates):
    sb.table("etl_jobs").update(updates).eq("id", job_id).execute()

def _inc_attempts(sb, job):
    # Claim is conditional on the state observed by fetch_job. Never overwrite
    # a job another agent has already claimed. DB response failures after commit
    # are intentionally fail-closed; they require reconciliation, not a blind retry.
    attempts_before = int(job.get("attempts") or 0)
    attempts = attempts_before + 1
    stamp = utc_now_iso()
    log(f"CLAIM_BEGIN job={job['id']} type={job['job_type']} attempts={attempts_before}->{attempts}")
    response = (sb.table("etl_jobs").update({
        "status": "in_progress",
        "started_at": stamp,
        "attempts": attempts
    }).eq("id", job["id"]).eq("status", "queued")
      .eq("attempts", attempts_before).execute())
    rows = response.data or []
    if len(rows) != 1:
        raise RuntimeError(
            f"CLAIM_NOT_CONFIRMED job={job['id']}: expected one returned row, got {len(rows)}; "
            "no execution started"
        )
    row = rows[0]
    if row.get("status") != "in_progress" or int(row.get("attempts") or 0) != attempts:
        raise RuntimeError(f"CLAIM_NOT_CONFIRMED job={job['id']}: unexpected returned state")
    log(f"CLAIM_CONFIRMED job={job['id']} attempts={attempts}")
    return attempts

def _handle_success(sb, job, *, params_patch: dict | None = None):
    params = dict(job.get("params") or {})
    for k in _DEPENDENCY_PARAM_KEYS:
        params.pop(k, None)
    if params_patch:
        params.update(params_patch)
    update = {
        "status": "done",
        "finished_at": utc_now_iso(),
        "error_text": None,
        "params": params,
    }
    sb.table("etl_jobs").update(update).eq("id", job["id"]).execute()
    log(f"Job {job['id']} done")


_SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}$")


def require_fg_chunk_parse_evidence(evidence) -> dict:
    """
    Validate PARSE_FG_TRANSFER_CHUNK success evidence before persistence.
    Raises ValueError on any incomplete/invalid contract — never mark done.
    """
    if not isinstance(evidence, dict):
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence must be a dict, got {type(evidence).__name__}"
        )

    required = (
        "parse_status",
        "parsed_row_count",
        "source_size_bytes",
        "source_hash",
        "parsed_at",
    )
    missing = [k for k in required if k not in evidence]
    if missing:
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence missing required keys: {missing}"
        )

    if evidence.get("parse_status") != "SUCCESS":
        raise ValueError(
            "PARSE_FG_TRANSFER_CHUNK evidence parse_status must be exactly 'SUCCESS', "
            f"got {evidence.get('parse_status')!r}"
        )

    prc = evidence.get("parsed_row_count")
    if isinstance(prc, bool) or not isinstance(prc, int):
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence parsed_row_count must be int, got {prc!r}"
        )
    if prc < 0:
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence parsed_row_count must be >= 0, got {prc}"
        )

    ssz = evidence.get("source_size_bytes")
    if isinstance(ssz, bool) or not isinstance(ssz, int):
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence source_size_bytes must be int, got {ssz!r}"
        )
    if ssz < 0:
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence source_size_bytes must be >= 0, got {ssz}"
        )

    sh = evidence.get("source_hash")
    if not isinstance(sh, str):
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence source_hash must be str, got {type(sh).__name__}"
        )
    sh_norm = sh.strip().lower()
    if sh_norm.startswith("sha256:"):
        raise ValueError(
            "PARSE_FG_TRANSFER_CHUNK evidence source_hash must not include a sha256: prefix"
        )
    if not _SHA256_HEX_RE.fullmatch(sh_norm):
        raise ValueError(
            "PARSE_FG_TRANSFER_CHUNK evidence source_hash must be 64 lowercase hex chars"
        )

    parsed_at = evidence.get("parsed_at")
    if not isinstance(parsed_at, str) or not parsed_at.strip():
        raise ValueError(
            "PARSE_FG_TRANSFER_CHUNK evidence parsed_at must be a non-empty ISO timestamp string"
        )
    try:
        dt = datetime.fromisoformat(parsed_at.strip().replace("Z", "+00:00"))
    except Exception as e:
        raise ValueError(
            f"PARSE_FG_TRANSFER_CHUNK evidence parsed_at is not a valid ISO timestamp: {parsed_at!r}"
        ) from e
    if dt.tzinfo is None:
        raise ValueError(
            "PARSE_FG_TRANSFER_CHUNK evidence parsed_at must be timezone-aware UTC"
        )

    # Persist normalized hash casing consistent with hashlib.hexdigest()
    out = dict(evidence)
    out["source_hash"] = sh_norm
    out["parse_status"] = "SUCCESS"
    out["parsed_row_count"] = prc
    out["source_size_bytes"] = ssz
    out["parsed_at"] = parsed_at.strip()
    return out


def extract_run_token(job: dict) -> str | None:
    """Resolve current-run identity: params.run_key, else idempotency_key |run= token."""
    params = job.get("params") or {}
    rk = params.get("run_key")
    if rk is not None and str(rk).strip():
        return str(rk).strip()
    idemp = job.get("idempotency_key") or ""
    m = _RUN_TOKEN_RE.search(str(idemp))
    if m:
        return m.group(1).strip()
    return None


def _company_norm(value) -> str:
    return (value or "").strip()


def _fetch_run_token(fetch_job: dict) -> str | None:
    return extract_run_token(fetch_job)


def _fetch_provenance_accepted(fetch_job: dict) -> bool:
    """Read server/client params; do not invent acceptance."""
    if (fetch_job.get("status") or "").lower() != "done":
        return False
    params = fetch_job.get("params") or {}
    fetch_status = str(params.get("fetch_status") or "").upper()
    validation_status = str(params.get("validation_status") or "").upper()
    if fetch_status == "ERROR" or validation_status == "SOURCE_ERROR_RESPONSE":
        return False
    if fetch_status == "SUCCESS" or validation_status == "ACCEPTED":
        return True
    # Post-hardening legacy-compatible: done + no error_text + source_hash present
    if fetch_job.get("error_text"):
        return False
    if params.get("source_hash"):
        return True
    return False


def find_current_run_vreg_fetch(sb, *, vreg_date: str, company: str, run_token: str):
    """Find FETCH_VREG_LOCAL for the same run+date+company (not historical date-only)."""
    res = (
        sb.table("etl_jobs")
        .select("*")
        .eq("job_type", "FETCH_VREG_LOCAL")
        .execute()
    )
    rows = res.data or []
    matches = []
    for r in rows:
        p = r.get("params") or {}
        if p.get("vreg_date") != vreg_date:
            continue
        if _company_norm(p.get("company")) != _company_norm(company):
            continue
        if _fetch_run_token(r) != run_token:
            continue
        matches.append(r)
    if not matches:
        return None
    # Prefer newest by created_at when duplicates exist
    matches.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    return matches[0]


def evaluate_vreg_upsert_eligibility(sb, job) -> tuple[bool, str | None, str | None]:
    """
    Returns (eligible, reason_if_not, dependency_job_id).
    Governed VREG upserts require same-run FETCH provenance — never date-only.
    """
    jt = (job.get("job_type") or "").strip()
    if jt not in GOVERNED_VREG_UPSERT_TYPES:
        return True, None, None

    params = job.get("params") or {}
    vreg_date = params.get("vreg_date")
    if not vreg_date:
        raise NonRetryableJobError(f"{jt}: missing required param 'vreg_date'")

    run_token = extract_run_token(job)
    if not run_token:
        raise NonRetryableJobError(
            f"{jt}: missing current-run identity (params.run_key or idempotency_key |run=); "
            "refusing historical company/date fallback"
        )

    company = params.get("company") or ""
    allow_fetch = params.get("allow_fetch", True)
    fetch_job = find_current_run_vreg_fetch(
        sb, vreg_date=vreg_date, company=company, run_token=run_token
    )

    if fetch_job is None:
        if allow_fetch:
            # In-process fetch path may establish provenance for this run.
            return True, None, None
        return (
            False,
            f"waiting for FETCH_VREG_LOCAL run={run_token} date={vreg_date}",
            None,
        )

    st = (fetch_job.get("status") or "").lower()
    dep_id = fetch_job.get("id")
    if st in ("queued", "in_progress"):
        return False, f"FETCH_VREG_LOCAL {dep_id} still {st}", dep_id
    if st == "error" or not _fetch_provenance_accepted(fetch_job):
        return (
            False,
            f"FETCH_VREG_LOCAL {dep_id} not accepted for run={run_token}",
            dep_id,
        )
    return True, None, dep_id


def _defer_for_dependency(
    sb,
    job,
    *,
    reason: str,
    dependency_job_id: str | None = None,
    waiting_message: str | None = None,
):
    """Re-queue without consuming attempts.

    VREG callers omit waiting_message (no error_text). Template/parser
    prerequisite waits may pass an operator-visible waiting_message.
    """
    nb = (_now_ts() + timedelta(minutes=BACKOFF_MINUTES)).isoformat()
    params = dict(job.get("params") or {})
    params["dependency_status"] = "waiting"
    params["dependency_reason"] = reason
    params["dependency_job_id"] = dependency_job_id
    params["dependency_checked_at"] = utc_now_iso()
    update = {
        "status": "queued",
        "not_before": nb,
        "started_at": None,
        "finished_at": None,
        "params": params,
    }
    if waiting_message is not None:
        update["error_text"] = waiting_message
    sb.table("etl_jobs").update(update).eq("id", job["id"]).execute()
    log(
        f"Job {job['id']} deferred (no attempt burn) until {nb}: {reason} "
        f"(dependency_job_id={dependency_job_id})"
    )


def evaluate_fetch_xml_template_ready(job) -> tuple[bool, str | None]:
    """Preflight FETCH_XML local template before attempt burn."""
    params = job.get("params") or {}
    request_path = params.get("request_path")
    if not request_path:
        return False, "WAITING_ON_LOCAL_TEMPLATE: missing params.request_path"
    try:
        _resolve_template_path(str(request_path))
        return True, None
    except LocalTemplateUnavailableError as e:
        return False, str(e)


def find_latest_fetch_xml_for_source_key(sb, source_key: str):
    """Newest FETCH_XML whose params.save_key matches parser source_key, or None."""
    if not source_key:
        return None
    res = (
        sb.table("etl_jobs")
        .select("*")
        .eq("job_type", "FETCH_XML")
        .execute()
    )
    rows = res.data or []
    matches = []
    for r in rows:
        p = r.get("params") or {}
        if p.get("save_key") == source_key:
            matches.append(r)
    if not matches:
        return None
    matches.sort(
        key=lambda x: (
            x.get("created_at") or "",
            str(x.get("id") or ""),
        ),
        reverse=True,
    )
    return matches[0]


def evaluate_parser_fetch_prerequisite(sb, job) -> tuple[bool, str | None, str | None]:
    """
    Returns (eligible, reason_if_not, dependency_job_id).

    Only defers when a concrete matching FETCH_XML exists and is not done.
    No matching FETCH_XML → eligible (preserve preload/historical behavior).
    """
    jt = (job.get("job_type") or "").strip()
    if jt not in SOURCE_KEY_PARSER_TYPES:
        return True, None, None
    params = job.get("params") or {}
    source_key = params.get("source_key")
    if source_key is None or not str(source_key).strip():
        return True, None, None

    source_key = str(source_key).strip()
    fetch_job = find_latest_fetch_xml_for_source_key(sb, source_key)
    if fetch_job is None:
        return True, None, None

    st = (fetch_job.get("status") or "").lower()
    dep_id = fetch_job.get("id")
    if st == "done":
        return True, None, dep_id
    if st in ("queued", "in_progress", "error"):
        reason = (
            f"WAITING_ON_FETCH_PREREQUISITE: source_key={source_key!r} "
            f"fetch_status={st} fetch_job_id={dep_id}"
        )
        return False, reason, dep_id
    # Unknown status — treat as not ready rather than burning parser attempts
    reason = (
        f"WAITING_ON_FETCH_PREREQUISITE: source_key={source_key!r} "
        f"fetch_status={st or 'unknown'} fetch_job_id={dep_id}"
    )
    return False, reason, dep_id


def _latest_jobs_by_source_key(rows, *, store: str, as_of_date: str, expected_keys: list) -> dict:
    """Map source_key -> newest matching job row for store/as_of among expected_keys."""
    wanted = set(expected_keys)
    store_up = (store or "").upper()
    best: dict = {}
    for r in rows:
        p = r.get("params") or {}
        sk = p.get("source_key")
        if sk not in wanted:
            continue
        if (p.get("store") or "").upper() != store_up:
            continue
        if p.get("as_of_date") != as_of_date:
            continue
        prev = best.get(sk)
        if prev is None:
            best[sk] = r
            continue
        prev_key = (prev.get("created_at") or "", str(prev.get("id") or ""))
        cur_key = (r.get("created_at") or "", str(r.get("id") or ""))
        if cur_key > prev_key:
            best[sk] = r
    return best


def evaluate_fg_finalize_prerequisite(sb, job) -> tuple[bool, str | None]:
    """
    Lightweight FINALIZE_FG_TRANSFER_SNAPSHOT readiness before attempt burn.

    Defers only when expected FETCH/PARSE prerequisites are incomplete.
    DB finalize_fg_transfer_snapshot remains the integrity authority.
    """
    params = job.get("params") or {}
    store = params.get("store")
    as_of_date = params.get("as_of_date")
    expected_keys = params.get("expected_keys") or []
    if not store or not as_of_date:
        # Let the normal handler raise ValueError (genuine param error).
        return True, None
    if not expected_keys:
        # No declared expectation list — do not invent a wait.
        return True, None

    store_up = str(store).upper()
    expected_keys = [str(k) for k in expected_keys]

    # 1) Authoritative chunk-presence helper (storage/fetch materialization)
    try:
        cres = sb.rpc(
            "fg_transfer_all_chunks_present",
            {
                "p_store": store_up,
                "p_as_of_date": as_of_date,
                "p_expected_keys": expected_keys,
            },
        ).execute()
        chunks_present = bool(cres.data)
    except Exception as e:
        return (
            False,
            "WAITING_ON_FG_TRANSFER_PREREQUISITES: "
            f"chunk presence check failed store={store_up} as_of={as_of_date}: {e}",
        )
    if not chunks_present:
        return (
            False,
            "WAITING_ON_FG_TRANSFER_PREREQUISITES: "
            f"expected chunks not present store={store_up} as_of={as_of_date} "
            f"expected_keys={len(expected_keys)}",
        )

    # 2) Matching PARSE_FG_TRANSFER_CHUNK jobs must all be done
    pres = (
        sb.table("etl_jobs")
        .select("id,status,params,created_at,job_type")
        .eq("job_type", "PARSE_FG_TRANSFER_CHUNK")
        .execute()
    )
    parse_by_key = _latest_jobs_by_source_key(
        pres.data or [],
        store=store_up,
        as_of_date=as_of_date,
        expected_keys=expected_keys,
    )
    for key in expected_keys:
        pj = parse_by_key.get(key)
        if pj is None:
            return (
                False,
                "WAITING_ON_FG_TRANSFER_PREREQUISITES: "
                f"missing PARSE_FG_TRANSFER_CHUNK for source_key={key!r} "
                f"store={store_up} as_of={as_of_date}",
            )
        st = (pj.get("status") or "").lower()
        if st != "done":
            return (
                False,
                "WAITING_ON_FG_TRANSFER_PREREQUISITES: "
                f"PARSE_FG_TRANSFER_CHUNK {pj.get('id')} status={st} "
                f"source_key={key!r} store={store_up} as_of={as_of_date}",
            )

    # 3) If a matching FETCH_XML exists and is not done, wait on it too
    fres = (
        sb.table("etl_jobs")
        .select("id,status,params,created_at,job_type")
        .eq("job_type", "FETCH_XML")
        .execute()
    )
    fetch_matches = []
    for r in fres.data or []:
        p = r.get("params") or {}
        if p.get("save_key") in expected_keys:
            fetch_matches.append(r)
    # newest per save_key
    fetch_by_key = {}
    for r in fetch_matches:
        sk = (r.get("params") or {}).get("save_key")
        prev = fetch_by_key.get(sk)
        if prev is None:
            fetch_by_key[sk] = r
            continue
        prev_key = (prev.get("created_at") or "", str(prev.get("id") or ""))
        cur_key = (r.get("created_at") or "", str(r.get("id") or ""))
        if cur_key > prev_key:
            fetch_by_key[sk] = r
    for key in expected_keys:
        fj = fetch_by_key.get(key)
        if fj is None:
            continue  # preload/historical OK if chunks+parses already satisfy
        st = (fj.get("status") or "").lower()
        if st != "done":
            return (
                False,
                "WAITING_ON_FG_TRANSFER_PREREQUISITES: "
                f"FETCH_XML {fj.get('id')} status={st} save_key={key!r} "
                f"store={store_up} as_of={as_of_date}",
            )

    return True, None


def maybe_cleanup_vreg_xml_after_success(sb, job):
    """Delete local voucher_register_YYYY-MM-DD.xml only when safe.

    Safety rules enforced:
      - Only for voucher job types (sales/purchases/rm_pm)
      - Requires params.vreg_date
      - Do not delete for today or yesterday unless params.force_refetch is True
      - Do not delete if any sibling voucher jobs (queued/in_progress/failed/error)
        exist for the same vreg_date and company
      - If deletion fails, log a warning only
    """
    try:
        voucher_jobs = {"UPSERT_VREG_SALES", "UPSERT_VREG_PURCHASES", "UPSERT_RM_PM_ISSUES"}
        jt = (job.get("job_type") or "").strip()
        if jt not in voucher_jobs:
            return

        params = job.get("params") or {}
        vreg_date = params.get("vreg_date")
        if not vreg_date:
            return
        company = params.get("company") or ""
        force_refetch = bool(params.get("force_refetch"))

        # conservative retention: do not delete today or yesterday unless force_refetch
        try:
            vdate = datetime.fromisoformat(vreg_date).date()
        except Exception:
            return
        today = datetime.now(timezone.utc).date()
        if not force_refetch and (today - vdate).days <= 1:
            log(f"VREG cleanup skipped for {vreg_date}: within retention window")
            return

        # Fetch all voucher-related jobs and check blocking statuses in Python to avoid
        # relying on JSON-operators portability. Exclude the current job by id.
        res = sb.table("etl_jobs").select("*").in_("job_type", list(voucher_jobs)).execute()
        rows = res.data or []
        blockers = []
        for r in rows:
            if r.get("id") == job.get("id"):
                continue
            st = (r.get("status") or "").lower()
            if st in ("queued", "in_progress", "failed", "error"):
                p = r.get("params") or {}
                if (p.get("vreg_date") == vreg_date) and ((p.get("company") or "") == company):
                    blockers.append((r.get("id"), r.get("job_type"), st))

        if blockers:
            log(f"VREG cleanup skipped for {vreg_date}: blocking sibling jobs present: {blockers}")
            return

        # Safe to delete local XML
        xml_path = Path(r"D:\tally-agent\work\vreg-in") / f"voucher_register_{vreg_date}.xml"
        try:
            if xml_path.exists():
                xml_path.unlink()
                log(f"VREG_CLEANUP: deleted local XML {xml_path}")
        except Exception as e:
            log(f"VREG_CLEANUP: WARNING could not delete {xml_path}: {e}")

    except Exception as e:
        log(f"VREG_CLEANUP: unexpected error: {e}")

def _handle_failure(sb, job, err_msg: str, attempts_now: int, *, retryable: bool = True):
    if retryable and attempts_now < MAX_RETRIES:
        nb = (_now_ts() + timedelta(minutes=BACKOFF_MINUTES)).isoformat()
        sb.table("etl_jobs").update({
            "status": "queued",
            "error_text": err_msg,
            "not_before": nb
        }).eq("id", job["id"]).execute()
        log(f"Job {job['id']} failed (attempt {attempts_now}/{MAX_RETRIES}); requeued for {nb}")
    else:
        sb.table("etl_jobs").update({
            "status": "error",
            "error_text": err_msg,
            "finished_at": utc_now_iso()
        }).eq("id", job["id"]).execute()
        if retryable:
            log(f"Job {job['id']} permanently failed after {attempts_now} attempts: {err_msg}")
        else:
            log(f"Job {job['id']} non-retryable failure (attempt {attempts_now}): {err_msg}")


def _is_retryable_exception(exc: Exception) -> bool:
    if isinstance(exc, TallySourceValidationError):
        return bool(exc.retryable)
    if isinstance(exc, NonRetryableJobError):
        return False
    if isinstance(exc, DependencyNotReady):
        return False
    if isinstance(exc, LocalTemplateUnavailableError):
        # Local prerequisite — handled by preflight; never a Tally retry class.
        return False
    # Transport / transient network
    try:
        import requests
        if isinstance(exc, (requests.Timeout, requests.ConnectionError)):
            return True
        if isinstance(exc, requests.HTTPError) and exc.response is not None:
            if 500 <= int(exc.response.status_code) <= 599:
                return True
            return False
    except Exception:
        pass
    # Zero-row fail-closed refusals are deterministic until source changes
    msg = str(exc)
    if "refused: parsed_row_count=0" in msg:
        return False
    if isinstance(exc, ValueError):
        return False
    return True

def recover_stale_jobs(sb):
    """
    Requeue stale non-FETCH_XML in_progress jobs left behind by agent shutdown,
    internet disconnection, or PC power-off.
    FETCH_XML stale handling remains in SQL preflight.
    """
    try:
        res = sb.rpc(
            "requeue_stale_in_progress_jobs",
            {"p_older_than": f"{STALE_JOB_RECOVERY_MINUTES} minutes"}
        ).execute()
        recovered = res.data if res and res.data is not None else 0
        if recovered:
            log(f"Recovered stale in_progress jobs: {recovered}")
    except Exception as e:
        log(f"Stale job recovery skipped/failed: {e}")

# ------------------- helpers to chain PARSE after FETCH -------------------

def _derive_as_of_date_from_key(save_key: str) -> str | None:
    """
    Expect keys like: raw/YYYY-MM-DD/<file>.xml
    Returns 'YYYY-MM-DD' or None if not found.
    """
    m = re.search(r"/(\d{4}-\d{2}-\d{2})/", save_key or "")
    return m.group(1) if m else None

def _derive_godown_label(p: dict) -> str | None:
    """
    Derive the human-friendly godown label.
    Priority:
      1) If tokens include GODOWN, use that (lets you go fully generic later).
      2) Infer from request_path filename (current setup).
    """
    tokens = p.get("tokens") or {}
    if tokens.get("GODOWN"):
        return str(tokens["GODOWN"])

    rp = (p.get("request_path") or "").lower()
    if "godownsummary_ik" in rp:
        return "Head Office Depot - IK"
    if "godownsummary_ok" in rp:
        return "Head Office Depot - OK"
    if "godownsummary_kkd" in rp:
        return "Kozhikode Depot"
    return None

def _enqueue_parse_after_fetch(sb, p: dict):
    """
    Enqueue PARSE_STOCK only after a successful FETCH_XML.
    Uses same save_key as source_key and an idempotency_key to avoid duplicates.
    Silently no-ops if we can't infer metadata (non-stock fetch templates).
    """
    save_key = p.get("save_key")
    if not save_key:
        return

    # First: RM-specific chaining when this fetch is the RM stock+rate XML.
    # This ensures parse jobs don't run before chunks are available.
    if "rm_stock_and_rate" in (save_key or ""):
        as_of_date = _derive_as_of_date_from_key(save_key)
        if as_of_date:
            run_key = p.get("run_key") or "manual"

            jobs = [
                ("PARSE_RM_STOCK_SNAPSHOT", f"rm_stock:{as_of_date}|run={run_key}",
                 {"source_key": save_key, "as_of_date": as_of_date, "target_godown": "Warehouse No.2 (Ready to Use)"}),
                ("PARSE_RM_RMS_STOCK_SNAPSHOT", f"rm_rms_stock:{as_of_date}|run={run_key}",
                 {"source_key": save_key, "as_of_date": as_of_date, "target_godown": "Warehouse No.2 (RMS)"}),
                ("PARSE_RM_INWARD_SNAPSHOT", f"rm_inward:{as_of_date}|run={run_key}",
                 {"source_key": save_key, "as_of_date": as_of_date, "target_godown": "Warehouse No.2 (Ready to Use)"}),
            ]

            for jt, idemp, params in jobs:
                try:
                    sb.table("etl_jobs").insert({
                        "job_type": jt,
                        "params": params,
                        "priority": 5,
                        "idempotency_key": idemp,
                    }).execute()
                    log(f"Enqueued {jt} for {as_of_date} (idemp={idemp})")
                except Exception as e:
                    # Duplicate idempotency_key or other insert error: log and continue.
                    log(f"{jt} enqueue skipped ({idemp}): {e}")

    # Existing FG stock chaining (preserve behavior)
    as_of_date = _derive_as_of_date_from_key(save_key)
    godown = _derive_godown_label(p)
    if not (as_of_date and godown):
        return

    idemp = f"fg_stock:{as_of_date}|{godown}"
    try:
        sb.table("etl_jobs").insert({
            "job_type": "PARSE_STOCK",
            "params": {
                "source_key": save_key,
                "godown_label": godown,
                "as_of_date": as_of_date
            },
            "priority": 5,
            "idempotency_key": idemp
        }).execute()
        log(f"Enqueued PARSE_STOCK for {godown} on {as_of_date} (idemp={idemp})")
    except Exception as e:
        # If a unique index exists on idempotency_key, duplicates will error. That's OK.
        log(f"PARSE_STOCK enqueue skipped ({idemp}): {e}")

# -------------------------------------------------------------------------

def _build_forecast_env(params: dict) -> dict:
    env = os.environ.copy()
    env["AS_OF_DATE"]        = (params.get("as_of_date") or "")
    env["HORIZON"]           = str(params.get("horizon") or 12)
    env["FROZEN_AFTER_DAY"]  = str(params.get("frozen_after_day") or 25)
    env["DRY_RUN"]           = "1" if str(params.get("dry_run")).lower() in ("1","true","yes") else "0"
    env["ROUND_MODE"]        = "ceil"
    return env

_FORECAST_REQUIRED_SCRIPTS = (BASELINE_SCRIPT, LLT_SCRIPT, SEASONAL_SCRIPT)


def _validate_forecast_execution_env() -> None:
    forecast_dir = Path(FORECAST_DIR)
    if not forecast_dir.is_dir():
        raise RuntimeError(f"FORECAST_CONFIG_ERROR: forecast directory not found: {FORECAST_DIR}")

    forecast_py = Path(FORECAST_PY)
    if not forecast_py.is_file():
        raise RuntimeError(f"FORECAST_CONFIG_ERROR: forecast Python executable not found: {FORECAST_PY}")

    for script_name in _FORECAST_REQUIRED_SCRIPTS:
        script_path = forecast_dir / script_name
        if not script_path.is_file():
            raise RuntimeError(
                f"FORECAST_CONFIG_ERROR: required forecast script not found: {script_path}"
            )


def _run_baseline(params: dict):
    _validate_forecast_execution_env()
    env = _build_forecast_env(params)
    res = subprocess.run([FORECAST_PY, BASELINE_SCRIPT], cwd=FORECAST_DIR, env=env, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"BASELINE failed rc={res.returncode}\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")

def _run_llt(params: dict):
    _validate_forecast_execution_env()
    env = _build_forecast_env(params)
    res = subprocess.run([FORECAST_PY, LLT_SCRIPT], cwd=FORECAST_DIR, env=env, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"LLT failed rc={res.returncode}\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")

def _run_seasonal(params: dict):
    _validate_forecast_execution_env()
    env = _build_forecast_env(params)
    res = subprocess.run([FORECAST_PY, SEASONAL_SCRIPT], cwd=FORECAST_DIR, env=env, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"SEASONAL failed rc={res.returncode}\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")

def main():
    sb = supa()
    try:
        log(f"Supabase REST URL: {getattr(sb, 'rest_url', '<unknown>')}")
    except Exception:
        pass
    try:
        log(f"Using vreg module at: {vreg_mod.__file__}")
    except Exception:
        pass
    log("Agent starting… (TEST, FETCH_XML, PARSE_*, UPSERT_*) with retry/backoff. Ctrl+C to stop.")
    try:
        # Attempt an initial recovery of stale in_progress jobs left from previous runs
        recover_stale_jobs(sb)
    except Exception:
        pass
    last_recovery_at = None
    while True:
        job = None
        attempts = None
        try:
            beat(sb)
            # Periodically attempt to recover stale in_progress jobs (every 10 minutes)
            try:
                now = _now_ts()
                if last_recovery_at is None or (now - last_recovery_at) > timedelta(minutes=10):
                    recover_stale_jobs(sb)
                    last_recovery_at = now
            except Exception:
                # Non-fatal: log via beat() next cycle or in recover_stale_jobs
                pass
            job = fetch_job(sb)
            if not job:
                time.sleep(5); continue

            log(f"Picked job {job['id']} type={job['job_type']}")
            jt_pre = (job.get("job_type") or "").strip()

            # Governed VREG upserts: same-run prerequisite check BEFORE attempt burn
            if jt_pre in GOVERNED_VREG_UPSERT_TYPES:
                try:
                    eligible, wait_reason, dep_id = evaluate_vreg_upsert_eligibility(sb, job)
                except NonRetryableJobError as e:
                    attempts = _inc_attempts(sb, job)
                    _handle_failure(sb, job, str(e), attempts, retryable=False)
                    time.sleep(1)
                    continue
                if not eligible:
                    _defer_for_dependency(
                        sb, job, reason=wait_reason or "prerequisite not ready", dependency_job_id=dep_id
                    )
                    time.sleep(1)
                    continue

            # FETCH_XML: local template preflight BEFORE attempt burn
            if jt_pre == "FETCH_XML":
                ready, wait_msg = evaluate_fetch_xml_template_ready(job)
                if not ready:
                    _defer_for_dependency(
                        sb,
                        job,
                        reason=wait_msg or "WAITING_ON_LOCAL_TEMPLATE",
                        waiting_message=wait_msg or "WAITING_ON_LOCAL_TEMPLATE",
                    )
                    time.sleep(1)
                    continue

            # PARSE_* with source_key: defer while matching FETCH_XML is not done
            if jt_pre in SOURCE_KEY_PARSER_TYPES:
                eligible, wait_reason, dep_id = evaluate_parser_fetch_prerequisite(sb, job)
                if not eligible:
                    _defer_for_dependency(
                        sb,
                        job,
                        reason=wait_reason or "WAITING_ON_FETCH_PREREQUISITE",
                        dependency_job_id=dep_id,
                        waiting_message=wait_reason or "WAITING_ON_FETCH_PREREQUISITE",
                    )
                    time.sleep(1)
                    continue

            # FINALIZE_FG_TRANSFER_SNAPSHOT: wait for expected fetch/parse readiness
            if jt_pre == "FINALIZE_FG_TRANSFER_SNAPSHOT":
                ready, wait_msg = evaluate_fg_finalize_prerequisite(sb, job)
                if not ready:
                    _defer_for_dependency(
                        sb,
                        job,
                        reason=wait_msg or "WAITING_ON_FG_TRANSFER_PREREQUISITES",
                        waiting_message=wait_msg or "WAITING_ON_FG_TRANSFER_PREREQUISITES",
                    )
                    time.sleep(1)
                    continue

            log(f"CLAIM_DISPATCH job={job['id']} type={jt_pre}")
            attempts = _inc_attempts(sb, job)

            p  = job.get("params") or {}
            jt = (job["job_type"] or "").strip()
            success_params_patch = None

            if jt == "TEST":
                log(f'TEST: "{p.get("message","no message")}"')

            elif jt == "FETCH_XML":
                # Fetch (your fetcher now has retries + long read timeout)
                log(f"FETCH_GUARD_ENTER job={job['id']} key={p['save_key']}")
                run_xml_fetch_guarded(p["request_path"], p["save_key"], p.get("tokens"))
                log(f"FETCH_GUARD_EXIT job={job['id']} key={p['save_key']}")

                # Chain parse only after a successful fetch
                _enqueue_parse_after_fetch(sb, p)

                # Gentle throttle to avoid hammering Tally
                time.sleep(POST_FETCH_SLEEP_SECONDS)

            elif jt == "FETCH_VREG_LOCAL":
                # Fetch vreg XML locally (writes to work/vreg-in only after validation)
                vres = handle_fetch_vreg_local(p)
                success_params_patch = {
                    "source_size_bytes": vres.source_size_bytes,
                    "source_hash": vres.source_hash,
                }
                # gentle throttle
                time.sleep(POST_FETCH_SLEEP_SECONDS)

            elif jt == "PARSE_STOCK":
                parse_and_load(p["source_key"], p["godown_label"], p["as_of_date"])

            elif jt == "PARSE_RM_STOCK_SNAPSHOT":
                parse_and_load_rm_snapshot(p["source_key"], p["as_of_date"], p.get("target_godown"))

            elif jt == "PARSE_RM_RMS_STOCK_SNAPSHOT":
                parse_and_load_rm_rms_snapshot(p["source_key"], p["as_of_date"], p.get("target_godown"))

            elif jt == "PARSE_RM_INWARD_SNAPSHOT":
                parse_and_load_rm_inward_snapshot(p["source_key"], p["as_of_date"], p.get("target_godown"))

            elif jt == "PARSE_PLM_STOCK_SNAPSHOT":
                parse_and_load_plm_snapshot(p["source_key"], p["as_of_date"])

            elif jt == "PARSE_IND_STOCK_SNAPSHOT":
                success_params_patch = parse_and_load_ind_snapshot(
                    p["source_key"], p["as_of_date"], p["run_id"], p["source_group"], p.get("company"))

            elif jt in RETIRED_JOB_TYPES:
                # Retired by the #641 canonical IND cutover: their tables are frozen archives. Never write them.
                raise NonRetryableJobError(
                    f"RETIRED_JOB_TYPE {jt}: replaced by PARSE_IND_STOCK_SNAPSHOT / PARSE_IND_MONTHLY")

            elif jt == "PARSE_PURCHASE_ORDERS":
                parse_and_load_purchase_orders(p["source_key"], p["as_of_date"])

            elif jt == "PARSE_GROUP_OUTSTANDING":
                parse_and_load_group_outstanding(p["source_key"], p["as_of_date"], p.get("group_name"))

            elif jt == "PARSE_EXPENSES_SNAPSHOT":
                parse_and_load_expenses_snapshot(p["source_key"], p["as_of_date"], p.get("expense_group"))

            elif jt == "PARSE_MONTHLY_GROUP_SUMMARY":
                parse_and_load_monthly_group_summary(p["source_key"], p["as_of_date"], p.get("tally_group"))

            elif jt == "PARSE_FG_TRANSFER_SNAPSHOT":
                # Validate required keys
                if not p.get("store") or not p.get("as_of_date"):
                    raise ValueError("PARSE_FG_TRANSFER_SNAPSHOT requires params.store and params.as_of_date")
                if not (p.get("source_key") or p.get("prefix")):
                    raise ValueError("PARSE_FG_TRANSFER_SNAPSHOT requires params.source_key or params.prefix")
                log(f"[fg_transfer] dispatch store={p.get('store')} as_of={p.get('as_of_date')} "
                    f"mode={'source_key' if p.get('source_key') else 'prefix'} "
                    f"source_key={p.get('source_key')} prefix={p.get('prefix')}")
                handle_fg_transfer_snapshot_job(p)

            elif jt == "PARSE_FG_TRANSFER_CHUNK":
                # Validate required keys
                if not p.get("store") or not p.get("as_of_date") or not p.get("source_key"):
                    raise ValueError("PARSE_FG_TRANSFER_CHUNK requires params.store, params.as_of_date and params.source_key")
                log(f"[fg_transfer] dispatch CHUNK store={p.get('store')} as_of={p.get('as_of_date')} source_key={p.get('source_key')}")
                evidence = handle_fg_transfer_chunk_job(p)
                success_params_patch = require_fg_chunk_parse_evidence(evidence)

            elif jt == "FINALIZE_FG_TRANSFER_SNAPSHOT":
                if not p.get("store") or not p.get("as_of_date"):
                    raise ValueError("FINALIZE_FG_TRANSFER_SNAPSHOT requires params.store and params.as_of_date")
                log(f"[fg_transfer] dispatch FINALIZE store={p.get('store')} as_of={p.get('as_of_date')}")
                finalize_fg_transfer_snapshot_job(
                    as_of_date=p["as_of_date"],
                    store=p["store"],
                    expected_keys=p.get("expected_keys"),
                )

            elif jt == "UPSERT_VREG_SALES":
                upsert_vreg_sales(p)

            elif jt == "UPSERT_VREG_PURCHASES":
                log(f"Running UPSERT_VREG_PURCHASES with params={p}")
                upsert_vreg_purchases(p)

            elif jt == "PARSE_IND_MONTHLY":
                success_params_patch = parse_and_load_ind_monthly(
                    p["source_key"], p["run_id"], p["item_name"], p["period_from"], p["period_to"],
                    p["source_group"], p.get("company"))

            elif jt == "UPSERT_RM_PM_ISSUES":
                upsert_rm_pm_issues(p)

            elif jt == "FORECAST_BASELINE":
                _run_baseline(p)

            elif jt == "FORECAST_LLT":
                _run_llt(p)
            
            elif jt == "FORECAST_SEASONAL":
                _run_seasonal(p)

            elif jt == "FORECAST_ALL":
                log("FORECAST_ALL: baseline -> llt -> seasonal")
                _run_baseline(p)
                _run_llt(p)
                _run_seasonal(p)

            else:
                raise ValueError(f"Unsupported job_type: {jt}")

            _handle_success(sb, job, params_patch=success_params_patch)
            # After marking job done, attempt conservative cleanup of local vreg XML
            try:
                maybe_cleanup_vreg_xml_after_success(sb, job)
            except Exception:
                # be defensive: cleanup must not affect job outcome
                pass

        except KeyboardInterrupt:
            log("Stopped by user."); break
        except Exception as e:
            emsg = str(e)
            log(f"Agent error: {emsg}")
            try:
                if job and attempts is not None:
                    _handle_failure(
                        sb, job, emsg, attempts, retryable=_is_retryable_exception(e)
                    )
                beat(sb, err=emsg)
            except Exception:
                pass
            time.sleep(5)

if __name__ == "__main__":
    main()