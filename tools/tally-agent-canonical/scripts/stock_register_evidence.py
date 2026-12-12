"""Bind a godown-specific one-day stock register to an existing item register."""
import argparse
from collections import Counter
from datetime import datetime
from decimal import Decimal
import hashlib
from io import BytesIO
import json
from pathlib import Path

from openpyxl import load_workbook


def read_register(path):
    raw = path.read_bytes()
    book = load_workbook(BytesIO(raw), read_only=True, data_only=True)
    try:
        sheet = book.active
        rows = list(sheet.values)
    finally:
        book.close()
    if tuple(rows[7][:10]) != (
        "Date", "Particulars", "Vch Type", "Vch No.", "Inwards", None,
        "Outwards", None, "Closing", None,
    ) or rows[4][0] != sheet.title:
        raise ValueError(f"Unexpected stock register layout in {path}")
    entries = []
    for number, row in enumerate(rows[9:], 10):
        if isinstance(row[0], datetime):
            entries.append({"row": number, "date": row[0].date().isoformat(),
                            "party": row[1], "voucher_type": row[2], "voucher_number": row[3],
                            "inward": row[4], "inward_value": row[5], "outward": row[6],
                            "outward_value": row[7], "closing": row[8], "closing_value": row[9]})
    return {"file": path.name, "sha256": hashlib.sha256(raw).hexdigest(), "item": sheet.title,
            "organization": rows[0][0], "scope_label": rows[5][0], "period_label": rows[6][0],
            "entries": entries}


def corroborate_day(scoped, longer):
    if (scoped["organization"], scoped["item"]) != (longer["organization"], longer["item"]):
        raise ValueError("Register organization or item differs")
    prefix = "Godown : "
    if not scoped["scope_label"].startswith(prefix) or not scoped["period_label"].startswith("For "):
        raise ValueError("One-day evidence must provide an explicit godown and date")
    day = datetime.strptime(scoped["period_label"].removeprefix("For "), "%d-%b-%y").date().isoformat()
    fields = ("date", "party", "voucher_type", "voucher_number", "inward",
              "inward_value", "outward", "outward_value")
    expected = Counter(tuple(e[k] for k in fields) for e in longer["entries"] if e["date"] == day)
    observed = Counter(tuple(e[k] for k in fields) for e in scoped["entries"])
    inward, outward = (sum((Decimal(str(e[k] or 0)) for e in scoped["entries"]), Decimal(0))
                       for k in ("inward", "outward"))
    closes = [e["closing"] for e in scoped["entries"] if e["closing"] is not None]
    return {"scope": scoped["scope_label"].removeprefix(prefix), "date": day,
            "matched_rows": sum((expected & observed).values()),
            "day_only_rows": sum((observed - expected).values()),
            "longer_only_rows": sum((expected - observed).values()),
            "inward": str(inward), "outward": str(outward), "net": str(inward - outward),
            "reported_closing": closes[-1] if closes else None}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("day_register", type=Path)
    parser.add_argument("item_register", type=Path)
    args = parser.parse_args()
    day_register = read_register(args.day_register)
    item_register = read_register(args.item_register)
    print(json.dumps({"day_register": day_register, "item_register": item_register,
                      "comparison": corroborate_day(day_register, item_register)}, ensure_ascii=False))
