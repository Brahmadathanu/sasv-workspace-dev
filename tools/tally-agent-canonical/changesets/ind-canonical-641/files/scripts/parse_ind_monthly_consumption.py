# scripts/parse_ind_monthly_consumption.py
"""Canonical IND monthly consumption parser/publisher (#641).  Replaces parse_item_monthly_consumption.py (retired).

One ITEMMONTHLYSUMMARY report = one item over a bounded run of CLOSED months inside ONE financial year / company.

Differences from the retired parser (each is covered by a test):
* it no longer manufactures twelve rows per financial year: only the months of the requested period are published, and
  the report must list exactly those months (a missing, extra or repeated month rejects the whole report -- nothing is
  published, nothing is deleted);
* months that are not yet closed are refused here and again by the database RPC (no future or partial months);
* a month listed WITHOUT an outward figure is recorded as NOT_REPORTED (no quantity, never zero) and is not evidence of
  consumption; zero exists only where Tally printed an explicit zero.  Whether Tally ever prints a blank for "no movement" is
  to be validated by the production pilot; only then may BLANK_MONTH_POLICY be changed (a reviewed code change).  A month the
  report does not list is never invented;
* publication is an UPSERT through one RPC (no delete-then-insert), other months and other items are untouched, the
  replaced values are archived by the database, and observation freshness (`observed_at`) is genuinely refreshed.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from lxml import etree

from .common import log, supa
from .ind_acquisition import (
    IND_AGENT_VERSION,
    MONTHLY_KEY_RE,
    SOURCE_GROUPS,
    IndSourceError,
    dec_str,
    load_verified_object,
    month_starts,
    normalize_item_name,
    normalize_uom,
    parse_number_with_unit,
    parse_ymd,
    today_ist,
    validate_monthly_period,
)
from .tally_source_validate import sanitize_tally_xml_bytes

PUBLISH_RPC = "ind_publish_monthly_consumption_v1"
# A month without an outward figure is NOT_REPORTED.  "ZERO_LISTED" (blank = no movement) stays disabled until the production pilot
# has shown, against a Tally export, that Tally really prints a blank for a month without movement.
BLANK_MONTH_POLICY = "NOT_REPORTED"
_MONTH_NUM = {m: i + 1 for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}


def _lname(tag) -> str:
    return tag.split("}", 1)[-1] if isinstance(tag, str) else str(tag)


def _month_number(text: str) -> int:
    t = (text or "").strip().lower()
    if t[:3] not in _MONTH_NUM:
        raise IndSourceError("UNKNOWN_PERIOD_LABEL", f"DSPPERIOD={text!r}")
    return _MONTH_NUM[t[:3]]


def parse_monthly_report(xml_bytes: bytes, d_from: date, d_to: date) -> tuple[list[dict], dict]:
    """Return (rows, summary) for exactly the months d_from..d_to.  Raises IndSourceError otherwise."""
    expected = month_starts(d_from, d_to)
    try:
        root = etree.fromstring(sanitize_tally_xml_bytes(xml_bytes))
    except etree.XMLSyntaxError as e:
        raise IndSourceError("MALFORMED_XML", str(e)) from e

    kids = list(root)
    periods: list[tuple[int, str, object]] = []
    i, n = 0, len(kids)
    while i < n:
        if _lname(kids[i].tag) != "DSPPERIOD":
            i += 1
            continue
        label = (kids[i].text or "").strip()
        j, stk = i + 1, None
        while j < n and _lname(kids[j].tag) != "DSPPERIOD":
            if stk is None and _lname(kids[j].tag) == "DSPSTKINFO":
                stk = kids[j]
            j += 1
        periods.append((_month_number(label), label, stk))
        i = j
    if not periods:
        raise IndSourceError("NO_PERIODS", "report lists no months")

    got = [p[0] for p in periods]
    want = [d.month for d in expected]
    if got != want:
        raise IndSourceError("MONTH_COVERAGE_MISMATCH", f"report months {got} != requested months {want}")

    rows: list[dict] = []
    units: set[str] = set()
    s = {"months": len(expected), "no_movement_months": 0, "not_reported_months": 0, "negative_values": 0, "zero_out_months": 0}
    uom_raw = None
    for d, (_num, _label, stk) in zip(expected, periods):
        in_t = out_t = None
        if stk is not None:
            in_t = stk.findtext(".//DSPSTKIN/DSPINQTY")
            out_t = stk.findtext(".//DSPSTKOUT/DSPOUTQTY")
        in_v, in_u = parse_number_with_unit(in_t, what=f"inward {d:%b %Y}")
        out_v, out_u = parse_number_with_unit(out_t, what=f"outward {d:%b %Y}")
        for u in (in_u, out_u):
            if u and normalize_uom(u):
                units.add(normalize_uom(u))
                uom_raw = uom_raw or u
        if out_v is None:
            if BLANK_MONTH_POLICY == "ZERO_LISTED" and in_v is None:
                state, ov = "NO_MOVEMENT_LISTED", Decimal(0)     # only after the pilot validated this Tally representation
                s["no_movement_months"] += 1
            else:
                state, ov = "NOT_REPORTED", None                  # unknown: never zero, never evidence of consumption
                s["not_reported_months"] += 1
        else:
            state, ov = "REPORTED", out_v
        iv = in_v                                                 # inward is informational; absent stays absent
        if (iv is not None and iv < 0) or (ov is not None and ov < 0):
            s["negative_values"] += 1
        if ov is not None and ov == 0:
            s["zero_out_months"] += 1
        rows.append({"month_start_date": d.isoformat(), "in_qty_value": dec_str(iv),
                     "out_qty_value": dec_str(ov), "qty_state": state, "uom_text": None})
    if len(units) > 1:
        raise IndSourceError("UOM_MISMATCH", f"report mixes units {sorted(units)}")
    for r in rows:
        r["uom_text"] = uom_raw
    return rows, s


def parse_and_load_ind_monthly(source_key: str, run_id: str, item_name: str, period_from: str, period_to: str,
                               source_group: str, company: str | None = None, *, sb=None, now=None) -> dict:
    if source_group not in SOURCE_GROUPS:
        raise IndSourceError("SOURCE_GROUP", f"{source_group!r}")
    m = MONTHLY_KEY_RE.match(source_key or "")
    if not m:
        raise IndSourceError("SOURCE_KEY_SHAPE", f"{source_key!r} is not a run-scoped IND monthly key")
    d_from, d_to = date.fromisoformat(period_from), date.fromisoformat(period_to)
    if (m.group(1), m.group(2), m.group(3)) != (d_from.strftime("%Y%m%d"), d_to.strftime("%Y%m%d"), run_id):
        raise IndSourceError("JOB_KEY_MISMATCH", "job params disagree with the object key")
    item = normalize_item_name(item_name)
    validate_monthly_period(d_from, d_to, today=today_ist(now))

    expect = {"kind": "MONTHLY", "run_id": run_id, "item_name": item, "source_group": source_group,
              "period_from": period_from, "period_to": period_to}
    if company:
        expect["company"] = company
    body, manifest = load_verified_object(source_key, expect)
    rows, summary = parse_monthly_report(body, d_from, d_to)

    run = {"run_id": run_id, "item_name": item, "source_group": source_group, "period_from": period_from,
           "period_to": period_to, "company": manifest["company"], "source_key": source_key,
           "source_hash": manifest["sha256"], "source_bytes": manifest["bytes"],
           "request_template": manifest.get("request_template"), "row_count": len(rows), "summary": summary,
           "fetched_at": manifest.get("fetched_at"), "agent_version": IND_AGENT_VERSION}
    client = sb or supa()
    res = client.rpc(PUBLISH_RPC, {"p_run": run, "p_rows": rows}).execute()
    out = res.data
    if isinstance(out, list) and len(out) == 1:
        out = out[0]
    if not isinstance(out, dict) or out.get("status") not in ("PUBLISHED", "ALREADY_PUBLISHED"):
        raise IndSourceError("PUBLISH_NOT_CONFIRMED", f"unexpected publication result {out!r}")
    log(f"PARSE_IND_MONTHLY item={item!r} {period_from}..{period_to} months={len(rows)} run={run_id} "
        f"status={out['status']} src={source_key}")
    return {"ind_publication": {"status": out["status"], "run_id": run_id, "rows": len(rows),
                                "source_hash": manifest["sha256"], "summary": summary}}
