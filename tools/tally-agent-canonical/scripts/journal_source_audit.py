"""Compare a retained Tally Voucher Register with Journal rows in a stock item export."""
import argparse
from collections import Counter
from datetime import date, datetime
from decimal import Decimal
import gzip
import hashlib
import json
from pathlib import Path

from lxml import etree
from openpyxl import load_workbook

from inv_movement_parse import INV_TAGS, parse_movement_lines, sanitize_xml_bytes


def audit(archive, workbook, day, expected_hash):
    stored = archive.read_bytes()
    xml = gzip.decompress(stored) if stored.startswith(b"\x1f\x8b") else stored
    digest = hashlib.sha256(xml).hexdigest()
    if digest != expected_hash:
        raise ValueError(f"Archive digest {digest} does not match extraction receipt")
    lines, stats = parse_movement_lines(xml, day.isoformat())
    root = etree.fromstring(sanitize_xml_bytes(xml), parser=etree.XMLParser(huge_tree=True))
    vouchers = [v for v in root.iter("VOUCHER")
                if (v.findtext("VOUCHERTYPENAME") or v.get("VCHTYPE")) == "Journal"]
    by_number = Counter(v.findtext("VOUCHERNUMBER") for v in vouchers)
    stock = load_workbook(workbook, read_only=True, data_only=True)
    try:
        sheet = stock.active
        selected = []
        for row_number, row in enumerate(sheet.values, 1):
            dt, party, kind, number, inward, amount = row[:6]
            if not isinstance(dt, datetime) or dt.date() != day or kind != "Journal" or inward is None:
                continue
            selected.append({
                "row": row_number, "voucher_number": str(number), "party": party,
                "inward": inward, "inward_value": amount, "xml_voucher_count": by_number[str(number)],
                "parsed_inward": str(sum((Decimal(line["qty_orig"]) for line in lines
                    if line["voucher_type"] == "Journal" and line["voucher_number"] == str(number)
                    and line["tally_item_name"] == sheet.title and line["direction"] == "IN"
                    and line["qty_orig"] is not None), Decimal(0))),
            })
    finally:
        stock.close()
    return {
        "source_sha256": digest, "register_sha256": hashlib.sha256(workbook.read_bytes()).hexdigest(),
        "parse_stats": stats, "register_inward": selected,
        "journal_inventory_paths": dict(Counter(
            "/".join(node.getroottree().getelementpath(node).split("/")[-3:])
            for v in vouchers for node in v.iter() if node.tag in INV_TAGS)),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("workbook", type=Path)
    parser.add_argument("day", type=date.fromisoformat)
    parser.add_argument("expected_hash")
    args = parser.parse_args()
    print(json.dumps(audit(**vars(args)), ensure_ascii=False))
