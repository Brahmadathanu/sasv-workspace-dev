# scripts/inv_movement_job.py
"""
Job types (Package C1):

  UPSERT_INV_MOVEMENTS   params: company (required), vreg_date (required YYYY-MM-DD),
                         run_key (optional), throttle_seconds (optional, default 2)
  PROBE_TALLY_COMPANY    params: company (required), probe_date (optional YYYY-MM-DD)

Design rules
  * The handler always fetches its OWN Voucher Register for the explicit company
    (no shared flat file => no company/FY cross-contamination).
  * Any failure is recorded server-side as a FAILED / UNAVAILABLE batch for that day and re-raised so
    the etl_jobs row ends in `error`. An extraction failure can never become a COMPLETE zero day.
  * A COMPLETE zero-line day is only written when the source validator CONFIRMED a structurally valid
    register with zero vouchers (SUCCESS_ZERO_ROWS_CONFIRMED) and stats.vouchers_seen == 0.
  * No classification here: the server (`ingest_inv_movement_day`) owns item mapping, UOM and class.
"""
from __future__ import annotations

import re
import time
from typing import Any, Dict, Optional

import requests

from .common import TALLY_URL, log, supa
from .inv_movement_parse import (
    PARSER_VERSION,
    InvMovementParseError,
    parse_movement_lines,
)
from .tally_source_validate import (
    PROFILE_VOUCHER_REGISTER,
    TallySourceValidationError,
    require_valid_tally_source,
)

# Tally LINEERROR texts that mean "this company cannot be selected" (treated as non-retryable).
_COMPANY_UNAVAILABLE_RE = re.compile(
    r"(could not set|not (?:loaded|open|found)|no such company|company .*not|SVCurrentCompany)", re.I
)


class CompanyUnavailable(ValueError):
    """Non-retryable: the requested Tally company cannot be selected (ValueError => agent treats as non-retryable)."""


def build_envelope(date_iso: str, company: str) -> str:
    ymd = date_iso.replace("-", "")
    comp = (company.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
    return f"""<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Data</TYPE><ID>Voucher Register</ID></HEADER>
  <BODY><DESC><STATICVARIABLES>
    <SVCURRENTCOMPANY>{comp}</SVCURRENTCOMPANY>
    <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
    <SVFROMDATE TYPE="Date">{ymd}</SVFROMDATE>
    <SVTODATE TYPE="Date">{ymd}</SVTODATE>
    <ExcludeCancelled>YES</ExcludeCancelled>
    <EXPLODEVOUCHERS>No</EXPLODEVOUCHERS>
  </STATICVARIABLES></DESC></BODY>
</ENVELOPE>"""


def _post(date_iso: str, company: str) -> bytes:
    r = requests.post(
        TALLY_URL,
        data=build_envelope(date_iso, company).encode("utf-8"),
        headers={"Content-Type": "text/xml"},
        timeout=(10, 600),
    )
    r.raise_for_status()
    return r.content


def _record_failure(sb, company: str, date_iso: str, status: str, run_key: Optional[str],
                    code: str, text: str) -> None:
    try:
        sb.rpc(
            "record_inv_movement_batch_failure",
            {"p_company": company, "p_date": date_iso, "p_status": status, "p_run_key": run_key,
             "p_error_code": code, "p_error_text": text},
        ).execute()
    except Exception as e:  # recording must never mask the original failure
        log(f"INV_MOVEMENT: could not record batch failure for {company} {date_iso}: {e}")


def _fetch_validated(date_iso: str, company: str):
    raw = _post(date_iso, company)
    result = require_valid_tally_source(raw, report_profile=PROFILE_VOUCHER_REGISTER)
    return raw, result


def upsert_inv_movements(params: Dict[str, Any]) -> Dict[str, Any]:
    company = (params.get("company") or "").strip()
    date_iso = params.get("vreg_date")
    if not company:
        raise ValueError("UPSERT_INV_MOVEMENTS: params.company is required (no implicit default company)")
    if not date_iso or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(date_iso)):
        raise ValueError("UPSERT_INV_MOVEMENTS: params.vreg_date (YYYY-MM-DD) is required")
    run_key = params.get("run_key")
    sb = supa()

    try:
        raw, vres = _fetch_validated(date_iso, company)
    except TallySourceValidationError as e:
        msg = str(e)
        if _COMPANY_UNAVAILABLE_RE.search(msg):
            _record_failure(sb, company, date_iso, "UNAVAILABLE", run_key, "TALLY_COMPANY_UNAVAILABLE", msg)
            raise CompanyUnavailable(f"company {company!r} unavailable in Tally: {msg}") from e
        _record_failure(sb, company, date_iso, "FAILED", run_key, getattr(e, "code", "SOURCE_INVALID"), msg)
        raise
    except Exception as e:
        _record_failure(sb, company, date_iso, "FAILED", run_key, type(e).__name__, str(e))
        raise

    try:
        lines, stats = parse_movement_lines(raw, date_iso)
    except InvMovementParseError as e:
        _record_failure(sb, company, date_iso, "FAILED", run_key, "PARSE_ERROR", str(e))
        raise

    stats["source_size_bytes"] = len(raw)
    allow_empty = (
        not lines
        and getattr(vres, "outcome", "") == "SUCCESS_ZERO_ROWS_CONFIRMED"
        and stats["vouchers_seen"] == 0
    )
    if not lines and not allow_empty and stats["vouchers_with_inventory"] == 0 and stats["vouchers_seen"] > 0:
        allow_empty = True  # valid register with vouchers but none carry stock lines (e.g. only receipts/payments)
    res = sb.rpc(
        "ingest_inv_movement_day",
        {"p_company": company, "p_date": date_iso, "p_run_key": run_key, "p_stats": stats,
         "p_lines": lines, "p_allow_empty": allow_empty},
    ).execute()
    out = res.data if res is not None else None
    if not isinstance(out, dict) or out.get("lines_parsed") != len(lines):
        raise RuntimeError(f"INV_MOVEMENT ingest acknowledgement mismatch: {out!r} vs {len(lines)} lines")
    log(
        f"UPSERT_INV_MOVEMENTS company={company!r} date={date_iso} vouchers={stats['vouchers_seen']} "
        f"parsed={len(lines)} stored={out.get('lines_stored')} out_of_scope={out.get('lines_out_of_scope')} "
        f"hash={stats['source_hash'][:12]}"
    )
    time.sleep(float(params.get("throttle_seconds", 2)))
    return {"company": company, "vreg_date": date_iso, "lines_parsed": out["lines_parsed"],
            "lines_stored": out.get("lines_stored"), "lines_out_of_scope": out.get("lines_out_of_scope"),
            "source_hash": stats["source_hash"], "parser_version": PARSER_VERSION}


def probe_tally_company(params: Dict[str, Any]) -> Dict[str, Any]:
    """Lightweight availability check: a one-day Voucher Register for the company. No DB writes."""
    company = (params.get("company") or "").strip()
    if not company:
        raise ValueError("PROBE_TALLY_COMPANY: params.company is required")
    probe_date = params.get("probe_date") or "2026-04-01"
    try:
        raw, vres = _fetch_validated(probe_date, company)
    except TallySourceValidationError as e:
        if _COMPANY_UNAVAILABLE_RE.search(str(e)):
            raise CompanyUnavailable(f"company {company!r} unavailable in Tally: {e}") from e
        raise
    return {"company": company, "probe_date": probe_date, "available": True,
            "source_size_bytes": len(raw), "validation_outcome": getattr(vres, "outcome", None)}
