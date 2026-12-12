"""Attribute book-stock reconciliation differences to non-posting canonical line classes.

Local-only. Inputs (all stay outside Git): the Stock Summary workbook, the canonical JSON
that reconcile_book_stock.py consumes, its --details output, and a read-only export of
non-posting canonical lines grouped by item (company, item, direction, class, voucher type,
in_stock_equation, norm_status, quantity). Nothing here writes to a database.

For every mismatching or held row it tests, per direction, whether adding a class of
non-posting lines to the stock equation would close the gap exactly. This is a what-if
diagnostic; it is not a stock correction and never changes canonical data.
"""
import argparse
from collections import Counter, defaultdict
from decimal import Decimal
import json
from pathlib import Path

if __package__:
    from .stock_summary_evidence import read_summary
else:
    from stock_summary_evidence import read_summary

SCENARIOS = {
    "production_stub_in": lambda l: l["cls"] == "production_stub" and l["dir"] == "IN",
    "unclassified_in": lambda l: l["cls"] == "unclassified" and l["dir"] == "IN",
    "unclassified_out": lambda l: l["cls"] == "unclassified" and l["dir"] == "OUT",
}


def attribute(summary, canonical, details, lines, company):
    byrow = {r["row"]: r for r in summary["records"]}
    status = {r["row"]: r["status"] for r in details}
    per_item = defaultdict(lambda: defaultdict(Decimal))
    non_ok = Counter()
    for line in lines:
        if line["co"] != company:
            continue
        if line["norm"] != "OK":
            non_ok[line["item"]] += line["n"]
        for name, test in SCENARIOS.items():
            if test(line) and line["norm"] == "OK":
                per_item[line["item"]][name] += Decimal(str(line["q"]))
    out = Counter()
    for row, item, _opening, inward, outward, held in canonical["rows"]:
        st = status[row]
        if st in ("BOOK_PARITY",):
            continue
        wb = byrow[row]
        d_in = Decimal(str(wb["inward"] or 0)) - Decimal(inward)
        d_out = Decimal(str(wb["outward"] or 0)) - Decimal(outward)
        have = per_item.get(item, {})
        add_in = have.get("production_stub_in", 0) + have.get("unclassified_in", 0)
        add_out = have.get("unclassified_out", 0)
        if non_ok.get(item):
            cause = "UOM_OR_ITEM_UNMAPPED_LINES"
        elif d_in == add_in and d_out == add_out and (add_in or add_out):
            cause = "CLOSED_BY_NONPOSTING_CLASSES"
        elif d_in == 0 and d_out == 0:
            cause = "NO_QUANTITY_GAP"
        else:
            cause = "RESIDUAL_UNEXPLAINED"
        out[(st, cause)] += 1
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("summary", type=Path)
    p.add_argument("canonical", type=Path)
    p.add_argument("details", type=Path, help="reconcile_book_stock.py --details output")
    p.add_argument("lines", type=Path, help="Local JSON of non-posting canonical lines")
    args = p.parse_args()
    summary = read_summary(args.summary)
    canonical, = json.loads(args.canonical.read_text())
    details = json.loads(args.details.read_text())["items"]
    lines = json.loads(args.lines.read_text())
    result = attribute(summary, canonical, details, lines, summary["company"])
    print(json.dumps({f"{s}|{c}": n for (s, c), n in sorted(result.items())}, indent=1))


if __name__ == "__main__":
    main()
