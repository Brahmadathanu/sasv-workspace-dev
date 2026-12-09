"""Join canonical stock aggregates to Stock Summary workbooks locally."""
import argparse
from collections import Counter
from decimal import Decimal
import json
from pathlib import Path

if __package__:
    from .stock_summary_evidence import read_summary
else:
    from stock_summary_evidence import read_summary


def reconcile(report, export):
    if report["sha256"] != export["hash"] or report["company"] != export["company"]:
        raise ValueError("Canonical export and Stock Summary identify different sources")
    if report["displayed_period"].split(" to ")[-1] != export["cutoff_label"]:
        raise ValueError("Canonical export and Stock Summary cutoffs differ")
    source_rows = {r["row"]: r for r in report["records"]}
    seen = set()
    for row, item, opening, inward, outward, held in export["rows"]:
        if row in seen:
            raise ValueError(f"Duplicate canonical evidence row {row}")
        seen.add(row)
        source = source_rows[row]
        opening, inward, outward = map(Decimal, (opening, inward, outward))
        if source["opening"] is None or Decimal(str(source["opening"])) != opening:
            raise ValueError(f"Opening evidence mismatch at row {row}")
        closing = opening + inward - outward
        match = {
            key: export["complete"] and Decimal(str(source[key] or 0)) == qty
            for key, qty in (("inward", inward), ("outward", outward), ("closing", closing))
        }
        status = (
            "CUTOFF_PENDING" if not export["complete"] else
            "ITEM_STOCK_HOLD" if held else
            "DIRECTION_OR_CLOSING_MISMATCH" if not all(match.values()) else
            "NEGATIVE_BOOK_QUANTITY" if closing < 0 else "BOOK_PARITY"
        )
        yield {"row": row, "item_id": item, "inward_match": match["inward"],
               "outward_match": match["outward"], "closing_match": match["closing"],
               "held_stock_lines": held, "status": status}


def main():
    from datetime import date

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("summary", type=Path)
    parser.add_argument("canonical", type=Path)
    parser.add_argument("--details", action="store_true")
    args = parser.parse_args()
    report = read_summary(args.summary)
    export, = json.loads(args.canonical.read_text())
    cutoff = date.fromisoformat(export["report_cutoff"])
    export["cutoff_label"] = f"{cutoff.day}-{cutoff:%b-%y}"
    items = list(reconcile(report, export))
    counts = Counter(item["status"] for item in items)
    matched = {key: sum(item[key] for item in items)
               for key in ("inward_match", "outward_match", "closing_match")}
    output = {"company": report["company"], "rows": len(items), "counts": counts, **matched}
    if args.details:
        output["items"] = items
    print(json.dumps(output))


if __name__ == "__main__":
    main()
