"""Local-only: corroborate Stock Summary rows whose name differs from the Stock Item Master only in
spelling/whitespace, and emit an audited supersession payload (append-only table, never an UPDATE) for the owner to review.

Nothing here connects to a database or uploads anything. Output (a SQL file and a JSON listing) contains
workbook-derived quantities, so write it OUTSIDE Git. A row is corrected only when ALL hold:
  1. the Summary name has no exact master match (status MISSING_OR_AMBIGUOUS_NAME),
  2. exactly one master row, among names unused by any Summary row, equals it after removing case,
     whitespace and punctuation, and no other master name does,
  3. that master row's opening equals the Summary opening (None counts as equal only to None),
  4. the DB identity (--db-items JSON: name, id, uom) has exactly one item for the candidate OR the
     Summary name, and its default UOM equals the master unit (after '.' and case normalisation).
Rows failing any test are listed with the reason and never written.
"""
import argparse, json, re, sys
from pathlib import Path

if __package__:
    from .stock_summary_evidence import read_summary, attach_master
else:
    from stock_summary_evidence import read_summary, attach_master

def _key(s): return re.sub(r"[^a-z0-9]", "", s.lower())
def _uom(u): return re.sub(r"[^a-z]", "", (u or "").lower())

def corroborate(summary, master, db_items, unmapped_names=()):
    from openpyxl import load_workbook
    report = read_summary(summary); attach_master(report, master)
    book = load_workbook(master, read_only=True, data_only=True)
    rows = list(book.active.values); book.close()
    by_name = {r[1]: (n, r[3], r[4]) for n, r in enumerate(rows[7:], 8)}
    master_only = report["master"]["master_only_names"]
    db = {}
    for it in db_items:
        db.setdefault(_key(it["name"]), []).append(it)
    unmapped = {_key(n) for n in unmapped_names}
    out = []
    for rec in report["records"]:
        if rec.get("master_status") != "MISSING_OR_AMBIGUOUS_NAME":
            continue
        cands = [m for m in master_only if _key(m) == _key(rec["name"])]
        res = {"company": report["company"], "summary_sha256": report["sha256"], "row": rec["row"],
               "summary_name": rec["name"], "candidates": cands}
        if len(cands) != 1:
            res["verdict"] = "NO_UNIQUE_MASTER_CANDIDATE"
        elif not db.get(_key(rec["name"])) and _key(rec["name"]) in unmapped:
            res.update(master_row=by_name[cands[0]][0], master_unit=by_name[cands[0]][1],
                       master_opening=by_name[cands[0]][2], summary_opening=rec["opening"])
            res["verdict"] = "OUTSIDE_RM_PM_IND_DOMAIN"
        else:
            mrow, unit, opening = by_name[cands[0]]
            res.update(master_row=mrow, master_unit=unit, master_opening=opening, summary_opening=rec["opening"])
            ids = db.get(_key(rec["name"]), [])
            if len(ids) != 1:
                res["verdict"] = "NO_UNIQUE_DB_ITEM"
            elif opening != rec["opening"]:
                res["verdict"] = "OPENING_DISAGREES"
            elif _uom(ids[0]["uom"]) != _uom(unit):
                res["verdict"] = "UOM_DISAGREES"
            else:
                res.update(item_id=ids[0]["id"], verdict="CORROBORATED")
        out.append(res)
    return out

def _q(s): return "'" + str(s).replace("'", "''") + "'"

def to_sql(results):
    """Inserts into the append-only supersession table (migration 20261209141000). Keep the output out of Git."""
    sql = ["-- Supersession payload. REVIEW BEFORE USE. Contains workbook-derived values: keep out of Git.", "begin;"]
    n = 0
    for r in results:
        if r["verdict"] == "CORROBORATED":
            op = "null" if r["master_opening"] is None else repr(r["master_opening"])
            sql.append("insert into app_private.sasv_opening_evidence_supersession(summary_sha256,summary_row,disposition,"
                       "inv_stock_item_id,master_name,master_row,source_uom,master_opening,basis) values "
                       f"({_q(r['summary_sha256'])},{r['row']},'NAME_CORRECTED',{r['item_id']},{_q(r['candidates'][0])},"
                       f"{r['master_row']},{_q(r['master_unit'])},{op},"
                       "'Unique normalised master name; opening and unit agree; one inventory item')" + ";")
            n += 1
        elif r["verdict"] == "OUTSIDE_RM_PM_IND_DOMAIN":
            sql.append("insert into app_private.sasv_opening_evidence_supersession(summary_sha256,summary_row,disposition,basis) values "
                       f"({_q(r['summary_sha256'])},{r['row']},'OUTSIDE_RM_PM_IND_DOMAIN',"
                       "'No inventory item; movement lines for this name are ITEM_UNMAPPED only')" + ";")
            n += 1
    sql.append(f"-- expect exactly {n} inserted rows; otherwise rollback.\ncommit;")
    return "\n".join(sql)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("summary", type=Path); p.add_argument("master", type=Path)
    p.add_argument("--db-items", type=Path, required=True)
    p.add_argument("--unmapped-names", type=Path, help="JSON list of names whose movement lines are ITEM_UNMAPPED only")
    p.add_argument("--sql-out", type=Path)
    a = p.parse_args()
    res = corroborate(a.summary, a.master, json.loads(a.db_items.read_text()),
                      json.loads(a.unmapped_names.read_text()) if a.unmapped_names else ())
    print(json.dumps(res, indent=1, default=str))
    if a.sql_out: a.sql_out.write_text(to_sql(res))

if __name__ == "__main__":
    main()
