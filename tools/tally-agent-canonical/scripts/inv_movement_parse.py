# scripts/inv_movement_parse.py
"""
Pure (no network / Supabase / dotenv) Voucher Register -> inventory movement lines.

Contract (Package C1, canonical inventory movement ETL):
  * One output record per inventory *allocation line* (voucher GUID + entry index
    + allocation index), carrying ORIGINAL quantity/UOM text, direction, godown,
    destination godown, voucher type / entry mode, ALTERID, narration.
  * NO business classification happens here. Classification (consumption vs
    adjustment vs transfer ...) is server-authoritative.
  * Cancelled / deleted / optional vouchers are never emitted; they are counted
    in `stats` so the caller can prove what was excluded.
  * Fail-closed: a voucher dated other than the requested day, a duplicate GUID,
    or an unparseable quantity on a non-empty line raises InvMovementParseError.
    An extraction problem can therefore never degrade to an empty/zero day.
"""
from __future__ import annotations

import hashlib
import io
import re
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, Iterable, List, Optional, Tuple

from lxml import etree

PARSER_VERSION = "inv-movement-v1.2"

_BAD_CTRL = re.compile(r"([^\x09\x0A\x0D\x20-퟿-�])")
_BAD_NUMREF = re.compile(r"&#(?:[0-8]|1\d|2\d|3[0-1]);")
_BAD_AMP = re.compile(r"&(?!(?:amp;|lt;|gt;|apos;|quot;|#\d+;))")

INV_TAGS = (
    "ALLINVENTORYENTRIES.LIST",
    "INVENTORYENTRIES.LIST",
    "INVENTORYENTRIESIN.LIST",
    "INVENTORYENTRIESOUT.LIST",
)
# Journal vouchers carry their stock under a ledger entry, not under a voucher-level inventory list
# (proved against the 2026-06-08 register: 19 Journals, Fire Wood only). Read ONLY for voucher type Journal.
LEDGER_STOCK_TAG = "INVENTORYALLOCATIONS.LIST"
_NUM_UNIT = re.compile(r"([-+]?\d[\d,]*\.?\d*|[-+]?\.\d+)\s*([^\d\s=,+-][^\s=]*)?")


class InvMovementParseError(ValueError):
    """Deterministic, fail-closed parse failure."""


def sanitize_xml_bytes(b: bytes) -> bytes:
    s = b.decode("utf-8", "replace")
    s = _BAD_CTRL.sub("", s)
    s = _BAD_NUMREF.sub("", s)
    s = _BAD_AMP.sub("&amp;", s)
    return s.encode("utf-8")


def _txt(el, *names: str) -> str:
    for n in names:
        t = el.findtext(n)
        if t is not None and t.strip():
            return t.strip()
    return ""


def _yes(el, *names: str) -> bool:
    return _txt(el, *names).lower() == "yes"


def _dec(s: str) -> Optional[Decimal]:
    s = (s or "").replace(",", "").strip()
    if not s:
        return None
    try:
        return Decimal(s)
    except InvalidOperation:
        return None


def parse_qty(text: str) -> Dict[str, Any]:
    """
    Parse a Tally quantity string while PRESERVING the original.

      '750.000 Kg. =  750000 Gm.' -> primary 750.000 'Kg.', alt 750000 'Gm.'
      '430 Nos'                   -> primary 430 'Nos'
      '1 Kg 500 Gm'  (compound)   -> primary 1 'Kg', status COMPOUND_UNIT
      ''                          -> status EMPTY
    Quantity magnitude only (sign is carried by `direction`).
    """
    raw = (text or "").strip()
    out: Dict[str, Any] = {
        "qty_raw": raw, "qty": None, "uom": None,
        "alt_qty": None, "alt_uom": None, "qty_status": "EMPTY",
    }
    if not raw:
        return out
    left, _, right = raw.partition("=")
    pairs = [(m.group(1), (m.group(2) or "").strip()) for m in _NUM_UNIT.finditer(left)]
    pairs = [(n, u) for n, u in pairs if _dec(n) is not None]
    if not pairs:
        out["qty_status"] = "UNPARSEABLE"
        return out
    n0, u0 = pairs[0]
    out["qty"] = abs(_dec(n0))
    out["uom"] = u0 or None
    out["qty_status"] = "OK" if len(pairs) == 1 else "COMPOUND_UNIT"
    if right.strip():
        rp = [(m.group(1), (m.group(2) or "").strip()) for m in _NUM_UNIT.finditer(right)]
        rp = [(n, u) for n, u in rp if _dec(n) is not None]
        if rp:
            out["alt_qty"] = abs(_dec(rp[0][0]))
            out["alt_uom"] = rp[0][1] or None
    return out


def _direction(tag: str, entry) -> Tuple[Optional[str], bool]:
    """(direction, conflict). Explicit IN/OUT container wins over ISDEEMEDPOSITIVE."""
    dp = _txt(entry, "ISDEEMEDPOSITIVE").lower()
    dp_dir = "IN" if dp == "yes" else ("OUT" if dp == "no" else None)
    if tag == "INVENTORYENTRIESIN.LIST":
        return "IN", dp_dir == "OUT"
    if tag == "INVENTORYENTRIESOUT.LIST":
        return "OUT", dp_dir == "IN"
    return dp_dir, False


def _stock_entries(v, vtype: str):
    """(tag, entry, extra_flags) for every stock entry of a voucher, in document order."""
    for child in v:
        if child.tag in INV_TAGS:
            yield child.tag, child, ()
        elif child.tag == "ALLLEDGERENTRIES.LIST" and vtype == "Journal":
            for ia in child.findall(LEDGER_STOCK_TAG):
                yield LEDGER_STOCK_TAG, ia, ("LEDGER_ALLOCATION_STOCK",)


STRUCTURE_SAMPLE_LIMIT = 50


def _ancestry(node, stop) -> str:
    tags = []
    while node is not None and node is not stop:
        tags.append(node.tag)
        node = node.getparent()
    return "/".join(reversed(tags))


def scan_stock_structure(v, vtype: str) -> Dict[str, Any]:
    """Structural completeness of ONE voucher, independent of business classification.

    Every element that names a stock item (STOCKITEMNAME with text) is placed in exactly one bucket:
      supported   - an entry the parser reads (via _stock_entries)
      duplicate   - nested inside a supported entry (an alternative representation of that entry; not read twice)
      unsupported - anywhere else: inventory evidence the parser does NOT turn into a movement line
    """
    read = [entry for _, entry, _ in _stock_entries(v, vtype)]
    read_ids = {id(e) for e in read}
    out = {"supported": 0, "duplicate": 0, "unsupported": []}
    for node in v.iter("STOCKITEMNAME"):
        if not (node.text or "").strip():
            continue
        parent = node.getparent()
        if parent is not None and id(parent) in read_ids:
            out["supported"] += 1
            continue
        anc = parent
        while anc is not None and anc is not v and id(anc) not in read_ids:
            anc = anc.getparent()
        if anc is not None and anc is not v:
            out["duplicate"] += 1
        else:
            out["unsupported"].append(_ancestry(parent, v))
    return out


def _s(x: Optional[Decimal]) -> Optional[str]:
    return None if x is None else format(x, "f")


def _line_hash(rec: Dict[str, Any]) -> str:
    keys = ("voucher_guid", "alter_id", "line_key", "voucher_type", "entry_mode",
            "tally_item_name", "godown", "dest_godown", "direction", "qty_raw", "amount",
            "voucher_shape", "tracking_no")
    h = hashlib.sha256("|".join(str(rec.get(k)) for k in keys).encode("utf-8"))
    return h.hexdigest()


def parse_movement_lines(
    xml_bytes: bytes, expected_date: str
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """
    expected_date: 'YYYY-MM-DD'. Returns (lines, stats).
    stats = vouchers_seen, vouchers_cancelled, vouchers_deleted, vouchers_optional,
            vouchers_with_inventory, lines, direction_conflicts, quantity_issues,
            source_hash, parser_version
    """
    clean = sanitize_xml_bytes(xml_bytes)
    exp_ymd = expected_date.replace("-", "")
    lines: List[Dict[str, Any]] = []
    seen_guids = set()
    st = {
        "vouchers_seen": 0, "vouchers_cancelled": 0, "vouchers_deleted": 0,
        "vouchers_optional": 0, "vouchers_with_inventory": 0, "lines": 0,
        "direction_conflicts": 0, "quantity_issues": 0,
        "source_hash": hashlib.sha256(xml_bytes).hexdigest(),
        "parser_version": PARSER_VERSION,
        "structure": {"inventory_bearing_vouchers": 0, "supported_allocations": 0,
                      "duplicate_representations": 0, "unsupported_allocations": 0,
                      "unsupported_vouchers": 0, "exceptions": []},
    }
    try:
        ctx = etree.iterparse(io.BytesIO(clean), tag="VOUCHER", recover=False, huge_tree=True)
        for _, v in ctx:
            st["vouchers_seen"] += 1
            guid = _txt(v, "GUID")
            if not guid:
                raise InvMovementParseError(f"voucher without GUID (number={_txt(v, 'VOUCHERNUMBER')!r})")
            if guid in seen_guids:
                raise InvMovementParseError(f"duplicate voucher GUID {guid}")
            seen_guids.add(guid)
            vdate = _txt(v, "DATE")
            if vdate != exp_ymd:
                raise InvMovementParseError(
                    f"voucher {guid} dated {vdate!r}, expected {exp_ymd!r} (company/period isolation)"
                )
            if _yes(v, "ISCANCELLED", "VCHSTATUSISCANCELLED"):
                st["vouchers_cancelled"] += 1
                v.clear(); continue
            if _yes(v, "ISDELETED", "VCHSTATUSISDELETED"):
                st["vouchers_deleted"] += 1
                v.clear(); continue
            if _yes(v, "ISOPTIONAL", "VCHSTATUSISOPTIONAL"):
                st["vouchers_optional"] += 1
                v.clear(); continue

            vtype = _txt(v, "VOUCHERTYPENAME") or v.get("VCHTYPE") or ""
            base = {
                "voucher_guid": guid,
                "voucher_remote_id": v.get("REMOTEID"),
                "alter_id": _txt(v, "ALTERID") or None,
                "master_id": _txt(v, "MASTERID") or None,
                "voucher_date": expected_date,
                "voucher_type": vtype,
                "voucher_status_type": _txt(v, "VCHSTATUSVOUCHERTYPE") or vtype,
                "voucher_number": _txt(v, "VOUCHERNUMBER"),
                "entry_mode": _txt(v, "VCHENTRYMODE"),
                "narration": _txt(v, "NARRATION")[:500],
            }
            sc = scan_stock_structure(v, vtype)
            ss = st["structure"]
            ss["supported_allocations"] += sc["supported"]
            ss["duplicate_representations"] += sc["duplicate"]
            if sc["supported"] or sc["duplicate"] or sc["unsupported"]:
                ss["inventory_bearing_vouchers"] += 1
            if sc["unsupported"]:
                ss["unsupported_allocations"] += len(sc["unsupported"])
                ss["unsupported_vouchers"] += 1
                if len(ss["exceptions"]) < STRUCTURE_SAMPLE_LIMIT:
                    paths: Dict[str, int] = {}
                    for pth in sc["unsupported"]:
                        paths[pth] = paths.get(pth, 0) + 1
                    for pth, n in sorted(paths.items()):
                        ss["exceptions"].append({"voucher_guid": guid, "voucher_type": vtype,
                                                 "voucher_number": _txt(v, "VOUCHERNUMBER"),
                                                 "ancestry": pth, "allocations": n})
            had_inv = False
            entry_idx = 0
            first_new = len(lines)
            for tag, child, extra_flags in _stock_entries(v, vtype):
                item = _txt(child, "STOCKITEMNAME")
                if not item:
                    continue  # empty placeholder entry
                entry_idx += 1
                had_inv = True
                direction, conflict = _direction(tag, child)
                if conflict:
                    st["direction_conflicts"] += 1
                entry_qty_txt = _txt(child, "ACTUALQTY") or _txt(child, "BILLEDQTY")
                entry_amt = _dec(_txt(child, "AMOUNT"))
                allocs = child.findall("BATCHALLOCATIONS.LIST")
                alloc_rows = []
                for a in allocs:
                    gd = _txt(a, "GODOWNNAME")
                    if not gd and not _txt(a, "ACTUALQTY", "BILLEDQTY"):
                        continue
                    alloc_rows.append((gd, _txt(a, "DESTINATIONGODOWNNAME"),
                                       _txt(a, "ACTUALQTY") or _txt(a, "BILLEDQTY"),
                                       _txt(a, "BATCHNAME"), _txt(a, "TRACKINGNUMBER")))
                if not alloc_rows:
                    alloc_rows = [(_txt(child, "BASICGODOWNNAME", "GODOWNNAME"), "", "", "", "")]
                multi = len(alloc_rows) > 1
                for ai, (gd, dgd, aq, bn, trk) in enumerate(alloc_rows):
                    # allocation qty when present; a single allocation may inherit the entry qty
                    qtxt = aq or (entry_qty_txt if not multi else "")
                    q = parse_qty(qtxt)
                    flags: List[str] = list(extra_flags)
                    if multi and not aq:
                        flags.append("ALLOC_QTY_MISSING")
                        q = parse_qty(entry_qty_txt) if ai == 0 else parse_qty("")
                        gd = gd or "MULTIPLE"
                    if conflict:
                        flags.append("DIRECTION_CONFLICT")
                    if q["qty_status"] in ("UNPARSEABLE", "COMPOUND_UNIT"):
                        st["quantity_issues"] += 1
                        flags.append(q["qty_status"])
                        if q["qty_status"] == "UNPARSEABLE":
                            raise InvMovementParseError(
                                f"voucher {guid} item {item!r}: unparseable quantity {qtxt!r}")
                    if direction is None:
                        flags.append("DIRECTION_UNKNOWN")
                    rec = dict(base)
                    rec.update({
                        "line_key": f"{guid}#{entry_idx}.{ai}",
                        "entry_index": entry_idx,
                        "alloc_index": ai,
                        "tally_item_name": item,
                        "godown": gd or None,
                        "dest_godown": dgd or None,
                        "batch_name": bn or None,
                        "tracking_no": (trk if trk and trk.lower() != "not applicable" else None),
                        "direction": direction,
                        "qty_raw": q["qty_raw"],
                        "qty_orig": _s(q["qty"]),
                        "uom_orig": q["uom"],
                        "alt_qty": _s(q["alt_qty"]),
                        "alt_uom": q["alt_uom"],
                        "qty_status": q["qty_status"],
                        "amount": _s(entry_amt),
                        "parse_flags": flags,
                    })
                    lines.append(rec)
            if had_inv:
                st["vouchers_with_inventory"] += 1
                dirs = {r["direction"] for r in lines[first_new:]}
                shape = ("BOTH" if {"IN", "OUT"} <= dirs else "IN_ONLY" if dirs == {"IN"}
                         else "OUT_ONLY" if dirs == {"OUT"} else "UNKNOWN")
                for r in lines[first_new:]:
                    r["voucher_shape"] = shape
                    r["line_hash"] = _line_hash(r)
            v.clear()
            while v.getprevious() is not None:
                del v.getparent()[0]
    except etree.XMLSyntaxError as e:
        raise InvMovementParseError(f"XML syntax error: {e}") from e
    st["lines"] = len(lines)
    return lines, st


def aggregate_census(lines: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """Aggregate-only census (no raw vouchers): used by census_vreg.py."""
    agg: Dict[Tuple, Dict[str, Any]] = {}
    for r in lines:
        k = (r["voucher_type"], r["entry_mode"], r["direction"])
        a = agg.setdefault(k, {"vouchers": set(), "lines": 0, "items": set(), "uoms": set(),
                               "godowns": set(), "flags": set(), "dest": 0, "dest_cross": 0, "tracking": 0})
        a["vouchers"].add(r["voucher_guid"]); a["lines"] += 1
        a["items"].add(r["tally_item_name"]); a["uoms"].add(r["uom_orig"] or "")
        a["godowns"].add(r["godown"] or ""); a["flags"].update(r["parse_flags"])
        if r["dest_godown"]:
            a["dest"] += 1
            if r["dest_godown"] != r["godown"]:
                a["dest_cross"] += 1
        if r.get("tracking_no"):
            a["tracking"] += 1
    return {k: {"vouchers": len(v["vouchers"]), "lines": v["lines"], "items": sorted(v["items"]),
                "uoms": sorted(v["uoms"]), "godowns": sorted(v["godowns"]),
                "flags": sorted(v["flags"]), "dest_lines": v["dest"],
                "dest_cross": v["dest_cross"], "tracking": v["tracking"]} for k, v in agg.items()}
