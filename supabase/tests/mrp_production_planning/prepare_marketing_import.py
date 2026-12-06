import argparse
import csv
import hashlib
from pathlib import Path

parser = argparse.ArgumentParser(description="Validate an authoritative Marketing submission and generate SQL.")
parser.add_argument("source", type=Path)
parser.add_argument("--ik-total", type=int, required=True)
parser.add_argument("--ok-total", type=int, required=True)
parser.add_argument("--checksum", required=True)
args = parser.parse_args()

with args.source.open(encoding="utf-8-sig", newline="") as stream:
    reader = csv.reader(stream)
    if next(reader, None) != ["SKU ID", "IK 4 months", "OK 4 Months"]:
        parser.error("Unexpected CSV header")
    raw = list(reader)
footer = tuple(int(float(value.replace(",", "").strip())) for value in raw.pop())
if footer[1:] != (args.ik_total, args.ok_total):
    parser.error("CSV footer does not match the approved four-month totals")
rows = sorted(tuple(map(int, row)) for row in raw)
if len(rows) != 585 or len({row[0] for row in rows}) != len(rows):
    parser.error("Expected 585 unique SKU IDs")
if tuple(sum(row[i] for row in rows) for i in (1, 2)) != footer[1:]:
    parser.error("SKU rows do not reconcile to the CSV footer")
if not all(sku > 0 and ik >= 0 and ok >= 0 and ik % 4 == ok % 4 == 0 for sku, ik, ok in rows):
    parser.error("Invalid SKU or target units")
monthly = [(sku, ik // 4, ok // 4) for sku, ik, ok in rows]
checksum = hashlib.md5(";".join(f"{sku},{ik},{ok}" for sku, ik, ok in monthly).encode()).hexdigest()
if checksum != args.checksum.lower():
    parser.error("Monthly target checksum mismatch")
values = ",\n".join(f"({sku},{ik},{ok})" for sku, ik, ok in monthly)
print(f"""WITH submission(sku_id,ik,ok) AS (VALUES
{values}
)
INSERT INTO public.forecast_marketing_monthly_target
  (sku_id,region_id,month_start,fallback_godown_id,target_units,source_md5)
SELECT s.sku_id,r.region_id,m.month_start::date,r.godown_id,r.units,'{checksum}'
FROM submission s
CROSS JOIN generate_series(date '2026-12-01',date '2027-03-01',interval '1 month') m(month_start)
CROSS JOIN LATERAL (
  VALUES (1,(select id from public.godowns where code='HO_IK' and region_id=1),s.ik),
         (2,(select id from public.godowns where code='HO_OK' and region_id=2),s.ok)
) r(region_id,godown_id,units)
ON CONFLICT (sku_id,region_id,month_start) DO UPDATE
SET target_units=excluded.target_units,
    fallback_godown_id=excluded.fallback_godown_id,
    source_md5=excluded.source_md5;
""")
