"""Render idempotent opening evidence inserts from the normalized workbook bundle."""
import argparse
import json
from pathlib import Path


def literal(value):
    if value is None:
        return "null"
    if type(value) in (int, float):
        return str(value)
    return "'" + value.replace("'", "''") + "'"


def values(rows):
    return ",\n".join("(" + ",".join(map(literal, row)) + ")" for row in rows)


def statements(bundle):
    reports = bundle["reports"]
    yield """insert into app_private.sasv_opening_evidence_source
(summary_sha256,master_sha256,summary_file,master_file,company,opening_as_of,report_cutoff,stock_scope)
values """ + values([
        (r["sha256"], r["master"]["sha256"], r["file"], r["master"]["file"],
         r["company"], r["master"]["opening_as_of"], r["master"]["cutoff"], "COMPANY")
        for r in reports
    ]) + " on conflict do nothing;"
    for report in reports:
        records = report["records"]
        for start in range(0, len(records), 450):
            rows = [(r["row"], r["name"], r.get("master_row"), r["base_uom"], r["opening"],
                     r.get("master_opening"), r["master_status"]) for r in records[start:start + 450]]
            yield """insert into app_private.sasv_opening_evidence
(summary_sha256,summary_row,item_name,master_row,source_uom,summary_opening,master_opening,status)
select """ + literal(report["sha256"]) + """, d.*
from (values """ + values([(0, "", 0, "", 0, 0, ""), *rows]) + """
) as d(summary_row,item_name,master_row,source_uom,summary_opening,master_opening,status)
where d.summary_row > 0 on conflict do nothing;"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("batch", type=int)
    args = parser.parse_args()
    queries = list(statements(json.loads(args.bundle.read_text())))
    print(queries[args.batch])
