"""Prove where Fire Wood Journal stock lines live in a raw Voucher Register and whether the
canonical parser admits them. Read-only; run on the worker host against a secured XML.

Output is JSON for the secured evidence directory. Ledger and party names are replaced by
short SHA-256 prefixes unless --names is passed, so a redacted summary can leave the host.

Per voucher of the requested types/numbers it records: voucher identity, every element
that carries a stock item or quantity with its ancestry path, whether that element sits
under a container the parser reads (INV_TAGS), the quantity text, godown, direction flag,
ledger roles, and what the parser actually emitted. The census section counts
stock-bearing paths by voucher type across the WHOLE file, so a nested container used by
other voucher types is visible too.
"""
import argparse
from collections import Counter, defaultdict
from datetime import date
import gzip
import hashlib
import json
from pathlib import Path

from lxml import etree

if __package__:
    from .inv_movement_parse import INV_TAGS, parse_movement_lines, sanitize_xml_bytes
else:
    from inv_movement_parse import INV_TAGS, parse_movement_lines, sanitize_xml_bytes

STOCK_TAGS = ("STOCKITEMNAME", "ACTUALQTY", "BILLEDQTY", "RATE", "GODOWNNAME", "BATCHNAME")


def _hash(text, names):
    text = (text or "").strip()
    return text if names or not text else "h:" + hashlib.sha256(text.encode()).hexdigest()[:10]


def _path(node, stop):
    tags = []
    while node is not None and node is not stop:
        tags.append(node.tag)
        node = node.getparent()
    return "/".join(reversed(tags))


def _stock_nodes(voucher):
    for node in voucher.iter():
        if node.tag in STOCK_TAGS and (node.text or "").strip():
            yield node


def audit(xml, day, journal_types=("Journal",), numbers=None, names=False):
    digest = hashlib.sha256(xml).hexdigest()
    lines, stats = parse_movement_lines(xml, day.isoformat())
    parsed_by_guid = defaultdict(list)
    for line in lines:
        parsed_by_guid[line["voucher_guid"]].append(line)
    root = etree.fromstring(sanitize_xml_bytes(xml), parser=etree.XMLParser(huge_tree=True))
    census = defaultdict(Counter)
    vouchers = []
    for v in root.iter("VOUCHER"):
        vtype = v.findtext("VOUCHERTYPENAME") or v.get("VCHTYPE") or ""
        stock = [n for n in _stock_nodes(v) if n.tag == "STOCKITEMNAME"]
        for node in stock:
            census[vtype]["/".join(_path(node, v).split("/")[:-1])] += 1
        number = v.findtext("VOUCHERNUMBER") or ""
        if vtype not in journal_types and not (numbers and number in numbers):
            continue
        guid = v.findtext("GUID") or ""
        ledgers = []
        for tag in ("ALLLEDGERENTRIES.LIST", "LEDGERENTRIES.LIST"):
            for e in v.findall(tag):
                ledgers.append({
                    "container": tag,
                    "ledger": _hash(e.findtext("LEDGERNAME"), names),
                    "deemed_positive": (e.findtext("ISDEEMEDPOSITIVE") or "").strip(),
                    "amount": (e.findtext("AMOUNT") or "").strip(),
                    "has_inventory_children": any(c.tag in INV_TAGS or c.tag.startswith("INVENTORY")
                                                   for c in e.iter() if c is not e),
                })
        elements = [{
            "path": _path(n, v), "tag": n.tag, "text": (n.text or "").strip()[:80],
            "under_parser_container": any(a.tag in INV_TAGS for a in n.iterancestors()),
        } for n in _stock_nodes(v)]
        emitted = parsed_by_guid.get(guid, [])
        vouchers.append({
            "voucher_number": number, "guid": guid, "voucher_type": vtype,
            "entry_mode": (v.findtext("VCHENTRYMODE") or "").strip(),
            "date": (v.findtext("DATE") or "").strip(),
            "alter_id": (v.findtext("ALTERID") or "").strip(),
            "cancelled": (v.findtext("ISCANCELLED") or "").strip(),
            "optional": (v.findtext("ISOPTIONAL") or "").strip(),
            "party": _hash(v.findtext("PARTYLEDGERNAME"), names),
            "reference": _hash(v.findtext("REFERENCE"), names),
            "ledger_entries": ledgers,
            "stock_elements": elements,
            "stock_item_count": sum(1 for e in elements if e["tag"] == "STOCKITEMNAME"),
            "parser_emitted": [{"item": l["tally_item_name"], "dir": l["direction"],
                                "qty": l["qty_orig"], "uom": l["uom_orig"]} for l in emitted],
        })
    missing = [v for v in vouchers if v["stock_item_count"] and not v["parser_emitted"]]
    hidden = [v for v in vouchers if v["stock_item_count"] == 0]
    return {
        "source_sha256": digest, "bytes": len(xml), "date": day.isoformat(), "parse_stats": stats,
        "selected_vouchers": len(vouchers),
        "selected_with_stock_elements_but_no_parser_lines": len(missing),
        "selected_without_any_stock_element": len(hidden),
        "stock_paths_by_voucher_type": {t: dict(c) for t, c in sorted(census.items())},
        "vouchers": vouchers,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("xml", type=Path, help="Voucher Register XML or .gz")
    p.add_argument("day", type=date.fromisoformat)
    p.add_argument("--numbers", nargs="*", help="Also select these voucher numbers")
    p.add_argument("--types", nargs="*", default=["Journal"])
    p.add_argument("--names", action="store_true", help="Keep ledger/party names (secured output only)")
    args = p.parse_args()
    raw = args.xml.read_bytes()
    xml = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
    print(json.dumps(audit(xml, args.day, tuple(args.types), set(args.numbers or ()), args.names),
                     ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
