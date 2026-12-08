"""Normalize Tally stock summaries without assuming base units or fiscal start dates."""
import argparse
from collections import Counter
from decimal import Decimal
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
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reports", type=Path, nargs="+", help="Stock summaries in fiscal order")
    args = parser.parse_args()
    reports = [read_summary(path) for path in args.reports]
    boundaries = [
        {"previous": previous["company"], "following": following["company"],
         "items": list(compare_boundaries(previous, following))}
        for previous, following in zip(reports, reports[1:])
    ]
    print(json.dumps({"reports": reports, "boundaries": boundaries}, ensure_ascii=False))


if __name__ == "__main__":
    main()
