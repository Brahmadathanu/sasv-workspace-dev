"""Parent-owned hard timeout for the existing FETCH_XML implementation.

Runs each FETCH_XML in a disposable process. The parent alone owns ETL job
status and enqueues parsers only after zero-exit success.
"""
import json
import os
from pathlib import Path
import subprocess
import sys

from .common import log

FETCH_XML_HARD_TIMEOUT_SECONDS = int(os.environ.get("TALLY_FETCH_HARD_TIMEOUT_SECONDS", "1800"))


def run_xml_fetch_guarded(request_path, save_key, tokens=None):
    if FETCH_XML_HARD_TIMEOUT_SECONDS < 30:
        raise ValueError("TALLY_FETCH_HARD_TIMEOUT_SECONDS must be >= 30")
    script_root = Path(__file__).resolve().parents[1]
    args = [
        sys.executable, "-m", "scripts.fetch_xml_worker",
        json.dumps({"request_path": request_path, "save_key": save_key,
                    "tokens": tokens or {}}, ensure_ascii=False),
    ]
    log(f"FETCH_XML worker starting key={save_key} hard_timeout_s={FETCH_XML_HARD_TIMEOUT_SECONDS}")
    try:
        result = subprocess.run(
            args, cwd=str(script_root), check=False,
            timeout=FETCH_XML_HARD_TIMEOUT_SECONDS,
        )
    except subprocess.TimeoutExpired as exc:
        # subprocess.run kills and waits for its direct child on timeout.
        # The worker never spawns descendants.
        raise TimeoutError(
            f"FETCH_XML_HARD_TIMEOUT: key={save_key}; "
            f"worker terminated after {FETCH_XML_HARD_TIMEOUT_SECONDS}s"
        ) from exc
    if result.returncode == 3:
        # deterministic request/contract defect (ValueError => non-retryable in the agent's classification)
        raise ValueError(f"FETCH_XML_REJECTED: key={save_key}; rc=3 (see worker stderr)")
    if result.returncode != 0:
        raise RuntimeError(f"FETCH_XML_WORKER_FAILED: key={save_key}; rc={result.returncode}")
    log(f"FETCH_XML worker completed key={save_key}")
