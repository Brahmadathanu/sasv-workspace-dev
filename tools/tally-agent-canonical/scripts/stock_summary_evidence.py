"""Normalize Tally stock summaries without assuming base units or fiscal start dates."""
import argparse
from collections import Counter
from decimal import Decimal
from datetime import datetime
import hashlib
from io import BytesIO
import json
from pathlib import Path

from openpyxl import load_workbook


def read_summary(path):
    raw = path.read_bytes()
    with BytesIO(raw) as source:
        book = load_workbook(source, read_only=True, data_only=True)
        try:
            sheet = book["Stock Summary"]
            rows = list(sheet.values)
        finally:
            book.close()
    if ([rows[9][i] for i in (1, 4, 7, 10)] != ["Quantity"] * 4
            or rows[5][0] != rows[7][1]
            or rows[-1][0] != "Grand Total"):
        raise ValueError(f"Unexpected stock summary layout in {path}")
    records = []
    for row_number, row in enumerate(rows[10:-1], 11):
        if not isinstance(row[0], str) or not row[0].strip():
            raise ValueError(f"Missing item name in {path}:{row_number}")
        raw_qty = [row[i] for i in (2, 5, 8, 11)]
        if any(q is not None and type(q) not in (int, float) for q in raw_qty):
            raise ValueError(f"Unexpected quantity in {path}:{row_number}")
        opening, inward, outward, closing = [Decimal(str(q or 0)) for q in raw_qty]
        records.append({
            "row": row_number, "name": row[0], "base_uom": None,
            "opening": raw_qty[0], "inward": raw_qty[1],
            "outward": raw_qty[2], "closing": raw_qty[3],
            "balance_delta": str(opening + inward - outward - closing),
        })
    return {
        "file": path.name, "sha256": hashlib.sha256(raw).hexdigest(),
        "sheet": sheet.title, "organization": rows[0][0], "company": rows[6][1],
        "displayed_period": rows[5][0], "stock_scope": "company-wide export",
        "records": records,
    }


def attach_master(report, path):
    """Bind explicit FY opening and base UOM by exact, unique source name."""
    raw = path.read_bytes()
    book = load_workbook(BytesIO(raw), read_only=True, data_only=True)
    try:
        sheet = book.active
        rows = list(sheet.values)
    finally:
        book.close()
    if (rows[0][0] != report["organization"] or tuple(rows[6][:5]) !=
            ("Sl. No.", "Name of Item", "Under", "Units", "Opening Qty")):
        raise ValueError(f"Unexpected stock master layout or organization in {path}")
    start, cutoff = [datetime.strptime(d, "%d-%b-%y").date()
                     for d in rows[5][0].split(" to ")]
    expected_years = f"{start.year}-{start.year + 1}"
    summary_cutoff = datetime.strptime(report["displayed_period"].split(" to ")[1],
                                      "%d-%b-%y").date()
    if (report["company"] != f"SASV {expected_years}" or (start.month, start.day) != (4, 1)
            or cutoff != summary_cutoff):
        raise ValueError(f"Stock master fiscal period or cutoff differs in {path}")
    items = {}
    for row_number, row in enumerate(rows[7:], 8):
        serial, name, group, unit, opening = row[:5]
        if serial != row_number - 7 or not name or not unit or name in items:
            raise ValueError(f"Invalid or repeated stock master identity in {path}:{row_number}")
        items[name] = row_number, group, unit, opening
    counts = Counter(record["name"] for record in report["records"])
    for record in report["records"]:
        name = record["name"]
        if name not in items or counts[name] != 1:
            record["master_status"] = "MISSING_OR_AMBIGUOUS_NAME"
            continue
        row_number, group, unit, opening = items[name]
        record.update(master_row=row_number, source_group=group, base_uom=unit,
                      master_opening=opening, master_status=(
                          "OPENING_MATCH" if record["opening"] == opening else "OPENING_MISMATCH"))
    report["master"] = {"file": path.name, "sha256": hashlib.sha256(raw).hexdigest(),
                        "sheet": sheet.title, "opening_as_of": start.isoformat(),
                        "cutoff": cutoff.isoformat(), "record_count": len(items),
                        "master_only_names": sorted(items.keys() - counts.keys())}


def compare_boundaries(previous, following):
    if previous["organization"] != following["organization"]:
        raise ValueError("Organization changed across the boundary")
    counts = [Counter(row["name"] for row in report["records"])
              for report in (previous, following)]
    before, after = [{row["name"]: row for row in report["records"]}
                     for report in (previous, following)]
    for name in sorted(before.keys() | after.keys()):
        old, new = before.get(name), after.get(name)
        if any(count[name] > 1 for count in counts):
            status = "ambiguous_exact_name"
        elif old is None:
            status = "only_in_following_export"
        elif new is None:
            status = "only_in_previous_export"
        elif old["base_uom"] and new["base_uom"] and old["base_uom"] != new["base_uom"]:
            status = "base_uom_changed"
        elif old["closing"] is None and new["opening"] is None:
            status = "both_blank"
        elif (old["closing"] or 0) == (new["opening"] or 0):
            status = "exact_quantity_match"
        else:
            status = "quantity_difference"
        yield {
            "name": name, "status": status,
            "previous_row": old["row"] if old else None,
            "following_row": new["row"] if new else None,
            "closing": old["closing"] if old else None,
            "opening": new["opening"] if new else None,
            "previous_uom": old["base_uom"] if old else None,
            "following_uom": new["base_uom"] if new else None,
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reports", type=Path, nargs="+", help="Stock summaries in fiscal order")
    parser.add_argument("--masters", type=Path, nargs="+", help="Corresponding FY masters in report order")
    args = parser.parse_args()
    reports = [read_summary(path) for path in args.reports]
    if args.masters:
        if len(args.masters) != len(reports):
            parser.error("Supply one stock item master per report")
        for report, master in zip(reports, args.masters):
            attach_master(report, master)
    boundaries = [
        {"previous": previous["company"], "following": following["company"],
         "items": list(compare_boundaries(previous, following))}
        for previous, following in zip(reports, reports[1:])
    ]
    print(json.dumps({"reports": reports, "boundaries": boundaries}, ensure_ascii=False))


if __name__ == "__main__":
    main()
