# scripts/inv_movement_job.py
"""
Canonical inventory movement jobs (RM / PM / IND). Version: see inv_movement_parse.PARSER_VERSION.

Actions (all executed inside the FETCH_XML worker subprocess via dispatch templates, so the code is
loaded fresh from disk on every job — no agent restart required):

  upsert  (template inv_movement_upsert.xml)  tokens: company, vreg_date, run_key
  probe   (template inv_company_probe.xml)    tokens: company, probe_date(optional)
  census  (template inv_movement_census.xml)  tokens: company, vreg_date  [local_file optional]
          -> aggregate-only voucher census returned through the server receipt (no raw vouchers)

Rules
  * company is mandatory; the handler fetches its OWN Voucher Register for that company.
  * Every attempt (success or failure) writes a server-visible receipt (record_inv_movement_receipt).
  * Failure never overwrites the last valid facts (server keeps last_success_* separate from last_attempt_*).
  * Exit code 0 only when the action succeeded; otherwise 1 (the agent marks the FETCH_XML job error).
  * No classification, item mapping or UOM conversion happens here (server authoritative).
"""
from __future__ import annotations

import ntpath
import os
import re
import socket
import sys
import time
import traceback
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

import requests

from .common import TALLY_URL, log, supa
from .inv_movement_parse import (
    PARSER_VERSION,
    InvMovementParseError,
    aggregate_census,
    parse_movement_lines,
)
from .inv_vreg_handoff import read_completed_producer_export
from .tally_source_validate import (
    PROFILE_VOUCHER_REGISTER,
    TallySourceValidationError,
    require_valid_tally_source,
)

DISPATCH_TEMPLATES = {
    "inv_movement_upsert.xml": "upsert",
    "inv_company_probe.xml": "probe",
    "inv_movement_census.xml": "census",
}
LOCAL_VREG_DIR = Path(os.environ.get("INV_LOCAL_VREG_DIR", r"D:\tally-agent\work\vreg-in"))
FUEL_CENSUS_KEYWORDS = ("fire wood", "firewood", "varali", "umi", "biomass", "briquette", "lpg")

_COMPANY_UNAVAILABLE_RE = re.compile(
    r"(could not set|not (?:loaded|open|found)|no such company|company .*not|SVCurrentCompany)", re.I)
_SECRET_RE = re.compile(r"(eyJ[A-Za-z0-9_\-]{20,}|sb_[a-z]+_[A-Za-z0-9_\-]{10,}|postgres(?:ql)?://\S+|"
                        r"(?:apikey|authorization|bearer|password|token)\s*[:=]\s*\S+)", re.I)


class CompanyUnavailable(ValueError):
    """The requested Tally company cannot be selected."""


def sanitize_text(text: Any, limit: int = 500) -> str:
    t = re.sub(r"[\x00-\x1f]+", " ", str(text or ""))
    return _SECRET_RE.sub("[redacted]", t).strip()[:limit]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def build_envelope(date_iso: str, company: str) -> str:
    ymd = date_iso.replace("-", "")
    comp = company.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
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
    r = requests.post(TALLY_URL, data=build_envelope(date_iso, company).encode("utf-8"),
                      headers={"Content-Type": "text/xml"}, timeout=(10, 600))
    r.raise_for_status()
    return r.content


def _fetch_validated(date_iso: str, company: str):
    raw = _post(date_iso, company)
    return raw, require_valid_tally_source(raw, report_profile=PROFILE_VOUCHER_REGISTER)


def _receipt(sb, rec: Dict[str, Any]) -> None:
    """Best-effort server receipt; must never mask the real outcome."""
    try:
        sb.rpc("record_inv_movement_receipt", {"p_receipt": rec}).execute()
    except Exception as e:  # noqa: BLE001
        log(f"INV_MOVEMENT: receipt write failed: {sanitize_text(e, 200)}")


def _record_failure(sb, company, date_iso, status, run_key, code, text) -> None:
    try:
        sb.rpc("record_inv_movement_batch_failure",
               {"p_company": company, "p_date": date_iso, "p_status": status, "p_run_key": run_key,
                "p_error_code": code, "p_error_text": sanitize_text(text, 400)}).execute()
    except Exception as e:  # noqa: BLE001
        log(f"INV_MOVEMENT: could not record batch failure: {sanitize_text(e, 200)}")


def _validate_params(action: str, params: Dict[str, Any]):
    company = (params.get("company") or "").strip()
    if not company:
        raise ValueError(f"{action}: params.company is required (no implicit default company)")
    date_iso = params.get("vreg_date") or params.get("probe_date") or ("2026-04-01" if action == "probe" else None)
    if not date_iso or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(date_iso)):
        raise ValueError(f"{action}: a YYYY-MM-DD date is required")
    return company, str(date_iso)


def _fetch_or_raise(sb, action, company, date_iso, run_key, record_batch):
    try:
        return _fetch_validated(date_iso, company)
    except TallySourceValidationError as e:
        msg = str(e)
        if _COMPANY_UNAVAILABLE_RE.search(msg):
            if record_batch:
                _record_failure(sb, company, date_iso, "UNAVAILABLE", run_key, "TALLY_COMPANY_UNAVAILABLE", msg)
            raise CompanyUnavailable(f"company {company!r} unavailable in Tally: {msg}") from e
        if record_batch:
            _record_failure(sb, company, date_iso, "FAILED", run_key, getattr(e, "code", "SOURCE_INVALID"), msg)
        raise
    except Exception as e:  # noqa: BLE001
        if record_batch:
            _record_failure(sb, company, date_iso, "FAILED", run_key, type(e).__name__, str(e))
        raise


def _record_structure(sb, company, date_iso, run_key, structure) -> None:
    """Structural completeness evidence for the day (supported / duplicate / unsupported allocations).
    Best effort like receipts, but a failure is logged loudly: the server integrity rule
    STRUCTURE_EVIDENCE_MISSING also flags a successful day that has no structure record."""
    try:
        sb.rpc("record_inv_movement_structure",
               {"p_company": company, "p_date": date_iso, "p_run_key": run_key,
                "p_parser_version": PARSER_VERSION, "p_structure": structure}).execute()
    except Exception as e:  # noqa: BLE001
        log(f"INV_MOVEMENT: structure evidence write failed: {sanitize_text(e, 200)}")


def upsert_inv_movements(params: Dict[str, Any], sb=None) -> Dict[str, Any]:
    company, date_iso = _validate_params("UPSERT_INV_MOVEMENTS", params)
    run_key = params.get("run_key")
    sb = sb or supa()
    producer_job = params.get("vreg_producer_job_id")
    details = {"source_mode": "direct"}
    lines = None
    if producer_job:
        try:
            raw = read_completed_producer_export(
                sb, LOCAL_VREG_DIR / "canonical-manifests", LOCAL_VREG_DIR,
                company, date_iso, producer_job, params["vreg_reusable_after"],
            )
            vres = require_valid_tally_source(raw, report_profile=PROFILE_VOUCHER_REGISTER)
            lines, stats = parse_movement_lines(raw, date_iso)
        except Exception as e:  # Reuse is optional; direct extraction has its existing failure path.
            details["reuse_rejected"] = type(e).__name__
        else:
            details = {"source_mode": "verified_legacy_handoff", "producer_job_id": producer_job}
    if lines is None:
        raw, vres = _fetch_or_raise(sb, "upsert", company, date_iso, run_key, True)
    try:
        if lines is None:
            lines, stats = parse_movement_lines(raw, date_iso)
    except InvMovementParseError as e:
        _record_failure(sb, company, date_iso, "FAILED", run_key, "PARSE_ERROR", str(e))
        raise
    stats["source_size_bytes"] = len(raw)
    stats["validation_outcome"] = getattr(vres, "outcome", None)
    allow_empty = (not lines) and (
        getattr(vres, "outcome", "") == "SUCCESS_ZERO_ROWS_CONFIRMED" or stats["vouchers_seen"] == 0
        or stats["vouchers_with_inventory"] == 0)
    res = sb.rpc("ingest_inv_movement_day",
                 {"p_company": company, "p_date": date_iso, "p_run_key": run_key,
                  "p_stats": {k: v for k, v in stats.items() if k != "structure"},
                  "p_lines": lines, "p_allow_empty": bool(allow_empty)}).execute()
    out = res.data if res is not None else None
    if not isinstance(out, dict) or out.get("lines_parsed") != len(lines):
        raise RuntimeError(f"ingest acknowledgement mismatch: {out!r} vs {len(lines)} lines")
    structure = stats.get("structure") or {}
    _record_structure(sb, company, date_iso, run_key, structure)
    return {"company": company, "vreg_date": date_iso, "stats": stats, "ingest": out, "details": details}


def probe_company(params: Dict[str, Any], sb=None) -> Dict[str, Any]:
    company, date_iso = _validate_params("probe", params)
    sb = sb or supa()
    raw, vres = _fetch_or_raise(sb, "probe", company, date_iso, params.get("run_key"), False)
    return {"company": company, "vreg_date": date_iso, "stats": {"source_size_bytes": len(raw),
            "validation_outcome": getattr(vres, "outcome", None)}}


def census_day(params: Dict[str, Any], sb=None) -> Dict[str, Any]:
    company, date_iso = _validate_params("census", params)
    sb = sb or supa()
    local = params.get("local_file")
    if local:
        p = (LOCAL_VREG_DIR / Path(str(local)).name)
        if not re.fullmatch(r"voucher_register_\d{4}-\d{2}-\d{2}\.xml", p.name) or not p.is_file():
            raise ValueError(f"census: local_file must be an existing voucher_register_YYYY-MM-DD.xml in {LOCAL_VREG_DIR}")
        raw, vres = p.read_bytes(), None
    else:
        raw, vres = _fetch_or_raise(sb, "census", company, date_iso, params.get("run_key"), False)
    lines, stats = parse_movement_lines(raw, date_iso)
    agg = aggregate_census(lines)
    combos = []
    for (vt, mode, d), v in sorted(agg.items(), key=lambda kv: -kv[1]["lines"])[:120]:
        combos.append({"voucher_type": vt, "entry_mode": mode, "direction": d, "vouchers": v["vouchers"],
                       "lines": v["lines"], "distinct_items": len(v["items"]), "uoms": v["uoms"],
                       "godowns": len(v["godowns"]), "dest_differs_lines": v["dest_cross"], "flags": v["flags"],
                       "tracking_lines": v["tracking"]})
    fuel = [{"item": l["tally_item_name"], "voucher_type": l["voucher_type"], "direction": l["direction"],
             "uom": l["uom_orig"], "qty": l["qty_orig"], "shape": l.get("voucher_shape")}
            for l in lines if any(k in l["tally_item_name"].lower() for k in FUEL_CENSUS_KEYWORDS)][:60]
    stats["validation_outcome"] = getattr(vres, "outcome", "local_file")
    return {"company": company, "vreg_date": date_iso, "stats": stats,
            "details": {"combos": combos, "fuel_lines": fuel, "local_file": bool(local)}}


_ACTIONS = {"upsert": upsert_inv_movements, "probe": probe_company, "census": census_day}


def _receipt_details(result, st):
    details = result.get("details")
    structure = st.get("structure")
    if structure is None:
        return details
    summary = {k: v for k, v in structure.items() if k != "exceptions"}
    return {**(details or {}), "structure": summary}


def run_action(action: str, params: Dict[str, Any], sb=None) -> Dict[str, Any]:
    """Run one action and ALWAYS write a receipt. Raises on failure (after the receipt is written)."""
    sb = sb or supa()
    started = _now()
    base = {"action": action, "company": (params.get("company") or "").strip() or None,
            "vreg_date": params.get("vreg_date") or params.get("probe_date"), "run_key": params.get("run_key"),
            "parser_version": PARSER_VERSION, "started_at": started, "host": socket.gethostname()}
    try:
        result = _ACTIONS[action](params, sb)
    except Exception as e:  # noqa: BLE001
        outcome = "UNAVAILABLE" if isinstance(e, CompanyUnavailable) else "FAILED"
        _receipt(sb, {**base, "outcome": outcome, "failure_code": type(e).__name__,
                      "failure_reason": sanitize_text(e), "finished_at": _now()})
        raise
    st, ing = result.get("stats", {}), result.get("ingest", {})
    _receipt(sb, {**base, "outcome": "SUCCESS", "validation_outcome": st.get("validation_outcome"),
                  "vouchers_seen": st.get("vouchers_seen"), "vouchers_with_inventory": st.get("vouchers_with_inventory"),
                  "lines_parsed": st.get("lines"), "lines_stored": ing.get("lines_stored"),
                  "lines_evidence_only": ing.get("lines_evidence_only"),
                  "unclassified_lines": ing.get("unclassified_lines"),
                  "unmapped_relevant_lines": ing.get("unmapped_relevant_lines"),
                  "norm_issue_lines": ing.get("norm_issue_lines"), "moved_vouchers": ing.get("moved_vouchers"),
                  "source_hash": st.get("source_hash"), "source_size_bytes": st.get("source_size_bytes"),
                  "details": _receipt_details(result, st), "finished_at": _now()})
    log(f"INV_MOVEMENT {action} company={base['company']!r} date={base['vreg_date']} ok "
        f"parsed={st.get('lines')} stored={ing.get('lines_stored')} parser={PARSER_VERSION}")
    return result


def run_dispatch(request_path: str, tokens: Optional[Dict[str, Any]]) -> int:
    """Entry used by the patched fetch_xml_worker. Returns the process exit code."""
    action = DISPATCH_TEMPLATES.get(ntpath.basename(str(request_path)).lower())
    if action is None:
        print(f"unknown inventory dispatch template {request_path!r}", file=sys.stderr)
        return 2
    try:
        run_action(action, dict(tokens or {}))
        time.sleep(float((tokens or {}).get("throttle_seconds", 1)))
        return 0
    except Exception:  # noqa: BLE001
        traceback.print_exc(file=sys.stderr)
        return 1


def is_dispatch_template(request_path: str) -> bool:
    return ntpath.basename(str(request_path or "")).lower() in DISPATCH_TEMPLATES
