"""Read unformatted, ordered Sheets values from stdin. No network or DB writes."""
from collections import defaultdict
from decimal import Decimal
import json
import sys


def normalize(tabs):
    def rows(name, width):
        for row in tabs[name][1:]:
            yield (row + [None] * width)[:width]

    def key(value):
        return str(value).casefold()

    def index(name):
        result = {}
        for row in rows(name, 6):
            if row[0]:
                result.setdefault(key(row[0]), row)
        return result

    prices, siddha, rates = map(index, ["prices", "siddha", "rm"])
    output = []
    deductions = defaultdict(list)
    identities = defaultdict(set)
    for r in rows("medicines", 22):
        if r[16]:
            token = key(r[16]) + key(r[17])
            identities[token].add((key(r[16]), key(r[17])))
            rate = rates.get(key(r[18]), [None, None])[1]
            if rate != r[20]:
                raise ValueError("RM rate lookup differs from frozen input")
            deductions[token].append(None if rate is None or r[19] is None else rate * r[19])

    def add(stage, item, unit, quantity, rate, batch=None, pack=None):
        if not item:
            return
        report_unit = prices.get(key(item), [None, None])[1] or siddha.get(key(item), [None]*3)[2]
        deduction = None
        if stage == "pending":
            token = key(item) + key(batch)
            values = deductions[token]
            if identities[token] - {(key(item), key(batch))}:
                raise ValueError("Concatenated item/batch key collision")
            if values and None not in values:
                deduction = sum(values)
        output.append(dict(stage=stage, item=item, uom=unit, report_uom=report_unit,
                           qty=quantity, rate=rate, batch=batch, pack=pack, deduction=deduction))

    def price(item, column):
        return prices.get(key(item), [None]*6)[column]

    for r in rows("stock", 14):
        add("bulk", r[0], r[2], r[1], price(r[0], 3))
        add("bottle", r[6], r[8], r[9], price(r[6], 4), pack=r[7])
    for r in rows("siddha", 6):
        add("siddha", r[0], r[2], r[3], r[4], r[1])
    for r in rows("medicines", 22):
        add("final", r[0], r[2], r[1], price(r[0], 2))
        add("pending", r[6], r[9], r[8], price(r[6], 2), r[7])
    expected = [r[:13] for r in tabs["statement"][5:] if len(r) > 1 and r[1]]
    if not expected or not output:
        raise ValueError("Missing statement or stage data")
    return {"inputs": output, "expected": expected}


if __name__ == "__main__":
    # Decimal strings are consumed as PostgreSQL numeric without binary rounding.
    print(json.dumps(normalize(json.load(sys.stdin, parse_float=Decimal)),
                     allow_nan=False, default=str))
