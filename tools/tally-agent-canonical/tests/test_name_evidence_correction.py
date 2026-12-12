"""Synthetic tests for the local name-evidence corroboration tool (no workbook data)."""
import scripts.name_evidence_correction as nec


def _run(monkeypatch, records, master_rows, master_only, db):
    class Book:
        active = type("S", (), {"values": master_rows})()
        def close(self): pass
    monkeypatch.setattr(nec, "read_summary", lambda p: {"company": "SASV T", "sha256": "h", "records": records})
    monkeypatch.setattr(nec, "attach_master", lambda r, p: r.update(master={"master_only_names": master_only}))
    import openpyxl
    monkeypatch.setattr(openpyxl, "load_workbook", lambda *a, **k: Book())
    return nec.corroborate("s", "m", db)


HEAD = [None] * 7
def mrows(*items):
    return HEAD + [(i + 1, n, "g", u, o) for i, (n, u, o) in enumerate(items)]


def rec(row, name, opening):
    return {"row": row, "name": name, "opening": opening, "master_status": "MISSING_OR_AMBIGUOUS_NAME"}


def test_unique_candidate_with_agreeing_uom_and_opening_is_corroborated(monkeypatch):
    out = _run(monkeypatch, [rec(5, "Menthol (Sri Lakshmi)", 2)], mrows(("Menthol (Srilakshmi)", "Kg.", 2)),
               ["Menthol (Srilakshmi)"], [{"id": 9, "name": "Menthol (Srilakshmi)", "uom": "Kg"}])
    assert out[0]["verdict"] == "CORROBORATED" and out[0]["item_id"] == 9 and out[0]["master_row"] == 8


def test_unit_disagreement_is_never_converted(monkeypatch):
    out = _run(monkeypatch, [rec(5, "Rose (Sri Lakshmi)", 1)], mrows(("Rose (Srilakshmi)", "Kg.", 1)),
               ["Rose (Srilakshmi)"], [{"id": 9, "name": "Rose (Srilakshmi)", "uom": "L"}])
    assert out[0]["verdict"] == "UOM_DISAGREES" and "item_id" not in out[0]


def test_opening_disagreement_and_missing_db_item_and_ambiguity(monkeypatch):
    a = _run(monkeypatch, [rec(5, "A  B", 1)], mrows(("A B", "Nos", 2)), ["A B"], [{"id": 1, "name": "A B", "uom": "Nos"}])
    assert a[0]["verdict"] == "OPENING_DISAGREES"
    b = _run(monkeypatch, [rec(5, "A  B", 1)], mrows(("A B", "Nos", 1)), ["A B"], [])
    assert b[0]["verdict"] == "NO_UNIQUE_DB_ITEM"
    c = _run(monkeypatch, [rec(5, "A  B", 1)], mrows(("A B", "Nos", 1), ("a-b", "Nos", 1)), ["A B", "a-b"], [])
    assert c[0]["verdict"] == "NO_UNIQUE_MASTER_CANDIDATE"


def test_sql_is_append_only_supersession_with_expected_count():
    sql = nec.to_sql([
        {"verdict": "CORROBORATED", "master_row": 8, "master_unit": "Kg.", "master_opening": 2, "summary_opening": 2,
         "summary_sha256": "h", "row": 5, "item_id": 9, "candidates": ["A B"]},
        {"verdict": "OUTSIDE_RM_PM_IND_DOMAIN", "summary_sha256": "h", "row": 7},
        {"verdict": "UOM_DISAGREES", "summary_sha256": "h", "row": 6}])
    assert sql.count("insert into") == 2 and "update " not in sql and "expect exactly 2" in sql
    assert "summary_row" in sql and "'NAME_CORRECTED'" in sql and "'OUTSIDE_RM_PM_IND_DOMAIN'" in sql


def test_unmapped_name_without_db_item_is_outside_domain(monkeypatch):
    out = _run(monkeypatch, [rec(5, "Pack  FG", 3)], mrows(("Pack FG", "Btl", 3)), ["Pack FG"], [])
    assert out[0]["verdict"] == "NO_UNIQUE_DB_ITEM"
    import scripts.name_evidence_correction as m
    monkeypatch.setattr(m, "read_summary", lambda p: {"company": "SASV T", "sha256": "h", "records": [rec(5, "Pack  FG", 3)]})
    out = m.corroborate("s", "m", [], ["Pack FG"])
    assert out[0]["verdict"] == "OUTSIDE_RM_PM_IND_DOMAIN"
