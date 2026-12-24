# scripts/parse_ind_stock_snapshot.py
"""Canonical IND stock snapshot parser/publisher (#641).  Replaces parse_consumables_stock_snapshot.py and
parse_fuel_stock_snapshot.py (both retired).  One job type, PARSE_IND_STOCK_SNAPSHOT, serves both Tally source
groups; the group is provenance only and both land in ONE canonical table.

Differences from the retired parsers (each is covered by a test):
* reads exactly the run-scoped object named by the job, verified against its manifest and sha256 -- no legacy key
  fallback, no "latest covering chunk";
* a report without recognisable items/closing structure is rejected; it never deletes anything and never succeeds;
* an explicit zero (or negative) closing quantity is kept as-is.  A closing block that Tally lists with a BLANK quantity is
  a genuine zero stock (owner-verified Tally semantics, #641 correction) and is stored as REPORTED 0 and counted
  (`blank_zero_items`).  An item with no closing block at all, and any rate Tally leaves blank, stay UNKNOWN (NULL); a report in
  which no item carries a printed quantity is rejected (NO_QUANTITIES), so an empty or broken report can never become zeros;
* duplicated item rows and mixed units are refused, not silently summed;
* publication is ONE database RPC (one transaction) scoped to (as_of_date, source group): a failure leaves the
  previous snapshot untouched, and the other source group is never touched.
"""
from __future__ import annotations

from decimal import Decimal

from lxml import etree

from .common import log, supa
from .ind_acquisition import (
    GROUP_FUEL,
    GROUP_IND,
    IND_AGENT_VERSION,
    SOURCE_GROUPS,
    STOCK_KEY_RE,
    IndSourceError,
    dec_str,
    load_verified_object,
    normalize_item_name,
    normalize_uom,
    parse_number_with_unit,
)
from .tally_source_validate import sanitize_tally_xml_bytes

PUBLISH_RPC = "ind_publish_stock_snapshot_v1"


def _lname(tag) -> str:
    return tag.split("}", 1)[-1] if isinstance(tag, str) else str(tag)


def _child_text(elem, local: str):
    """Text of the first descendant named `local`; None when the element is absent (blank text -> '')."""
    for n in elem.iter():
        if _lname(n.tag) == local:
            return (n.text or "").strip()
    return None


def parse_stock_report(xml_bytes: bytes) -> tuple[list[dict], dict]:
    """Return (rows, summary).  Raises IndSourceError for an unusable report."""
    try:
        root = etree.fromstring(sanitize_tally_xml_bytes(xml_bytes))
    except etree.XMLSyntaxError as e:
        raise IndSourceError("MALFORMED_XML", str(e)) from e

    items: dict[str, dict] = {}
    order: list[str] = []
    current: dict | None = None
    for node in root.iter():
        tag = _lname(node.tag)
        if tag == "DSPACCNAME":
            name = normalize_item_name(_child_text(node, "DSPDISPNAME"))
            if not name:
                current = None
                continue
            if name in items:
                raise IndSourceError("DUPLICATE_ITEM", f"item {name!r} appears more than once in the report")
            current = {"name": name, "blocks": []}
            items[name] = current
            order.append(name)
        elif tag == "DSPSTKINFO" and current is not None:
            cl = next((n for n in node.iter() if _lname(n.tag) == "DSPSTKCL"), None)
            if cl is None:
                continue
            current["blocks"].append({
                "qty": _child_text(cl, "DSPCLQTY"),
                "rate": _child_text(cl, "DSPCLRATE"),
            })

    if not items:
        raise IndSourceError("NO_ITEMS", "report carries no named items")
    if not any(i["blocks"] for i in items.values()):
        raise IndSourceError("NO_CLOSING_STRUCTURE", "no item carries a closing stock block")

    rows: list[dict] = []
    s = {"items": 0, "zero_qty_items": 0, "negative_qty_items": 0, "positive_qty_items": 0,
         "unknown_qty_items": 0, "unknown_rate_items": 0, "multi_block_items": 0, "no_block_items": 0,
         "blank_zero_items": 0, "printed_qty_items": 0}
    for name in order:
        it = items[name]
        blocks = it["blocks"]
        qtys: list[Decimal | None] = []
        blank_blocks = printed_blocks = 0
        rates: list[Decimal | None] = []
        units: set[str] = set()
        for b in blocks:
            q, qu = parse_number_with_unit(b["qty"], what=f"closing qty of {name!r}")
            r, _ru = parse_number_with_unit(b["rate"], what=f"closing rate of {name!r}")
            if q is None:
                q = Decimal(0)          # structurally listed closing block with a blank quantity = zero stock
                blank_blocks += 1
            else:
                printed_blocks += 1
            qtys.append(q)
            rates.append(r if (r is not None and r > 0) else None)
            if qu and normalize_uom(qu):
                units.add(normalize_uom(qu))
        if len(units) > 1:
            raise IndSourceError("UOM_MISMATCH", f"item {name!r} reports mixed units {sorted(units)}")
        uom_raw = None
        for b in blocks:
            _q, qu = parse_number_with_unit(b["qty"], what="qty")
            if qu:
                uom_raw = qu
                break

        if not blocks:
            qty = None
            s["no_block_items"] += 1
        else:
            qty = sum(qtys, Decimal(0))      # blank blocks already counted as zero
        if len(blocks) > 1:
            s["multi_block_items"] += 1
        if blank_blocks:
            s["blank_zero_items"] += 1
        if printed_blocks:
            s["printed_qty_items"] += 1

        positive = [(q, r) for q, r in zip(qtys, rates) if r is not None]
        rate: Decimal | None = None
        if positive:
            distinct = {r for _q, r in positive}
            if len(distinct) == 1:
                rate = next(iter(distinct))
            else:
                wq = sum((q for q, _r in positive if q is not None and q > 0), Decimal(0))
                if wq > 0:
                    rate = sum((q * r for q, r in positive if q is not None and q > 0), Decimal(0)) / wq
        if rate is not None:
            rate = rate.quantize(Decimal("0.01"))
        else:
            s["unknown_rate_items"] += 1

        s["items"] += 1
        if qty is None:
            s["unknown_qty_items"] += 1
        elif qty == 0:
            s["zero_qty_items"] += 1
        elif qty < 0:
            s["negative_qty_items"] += 1
        else:
            s["positive_qty_items"] += 1

        rows.append({
            "tally_item_name": name,
            "qty_value": dec_str(qty),
            "qty_state": "REPORTED" if qty is not None else "NOT_REPORTED",
            "rate_value": dec_str(rate),
            "uom_text": uom_raw,
        })
    if s["printed_qty_items"] == 0:
        raise IndSourceError("NO_QUANTITIES", "no item carries a printed closing quantity; report is unusable")
    return rows, s


def parse_and_load_ind_snapshot(source_key: str, as_of_date: str, run_id: str, source_group: str,
                                company: str | None = None, *, sb=None) -> dict:
    """Publish one verified snapshot.  Returns the evidence dict recorded on the job."""
    if source_group not in SOURCE_GROUPS:
        raise IndSourceError("SOURCE_GROUP", f"{source_group!r}")
    m = STOCK_KEY_RE.match(source_key or "")
    if not m:
        raise IndSourceError("SOURCE_KEY_SHAPE", f"{source_key!r} is not a run-scoped IND stock key")
    key_date, key_code, key_run = m.groups()
    if key_date != as_of_date or key_run != run_id or key_code != SOURCE_GROUPS[source_group]:
        raise IndSourceError("JOB_KEY_MISMATCH", "job params disagree with the object key")

    expect = {"kind": "STOCK", "run_id": run_id, "source_group": source_group, "as_of_date": as_of_date}
    if company:
        expect["company"] = company
    body, manifest = load_verified_object(source_key, expect)
    rows, summary = parse_stock_report(body)
    if manifest.get("summary", {}).get("items") != summary["items"]:
        raise IndSourceError("MANIFEST_COUNT_MISMATCH", "item count differs between fetch and parse")

    run = {
        "run_id": run_id, "source_group": source_group, "as_of_date": as_of_date,
        "company": manifest["company"], "source_key": source_key, "source_hash": manifest["sha256"],
        "source_bytes": manifest["bytes"], "request_template": manifest.get("request_template"),
        "row_count": len(rows), "summary": summary, "fetched_at": manifest.get("fetched_at"),
        "agent_version": IND_AGENT_VERSION,
    }
    client = sb or supa()
    res = client.rpc(PUBLISH_RPC, {"p_run": run, "p_rows": rows}).execute()
    out = res.data
    if isinstance(out, list) and len(out) == 1:
        out = out[0]
    if not isinstance(out, dict) or out.get("status") not in ("PUBLISHED", "ALREADY_PUBLISHED"):
        raise IndSourceError("PUBLISH_NOT_CONFIRMED", f"unexpected publication result {out!r}")
    log(f"PARSE_IND_STOCK_SNAPSHOT group={source_group!r} items={len(rows)} date={as_of_date} "
        f"run={run_id} status={out['status']} src={source_key}")
    return {"ind_publication": {"status": out["status"], "run_id": run_id, "rows": len(rows),
                                "source_hash": manifest["sha256"], "summary": summary}}
