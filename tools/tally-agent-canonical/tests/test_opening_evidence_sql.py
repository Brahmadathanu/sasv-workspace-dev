from scripts.opening_evidence_sql import statements


def test_opening_sql_preserves_blanks_explicit_zero_and_quoted_identity():
    bundle = {"reports": [{
        "sha256": "a" * 64, "file": "summary.xlsx", "company": "SASV 2026-2027",
        "master": {"sha256": "b" * 64, "file": "master.xlsx",
                   "opening_as_of": "2026-04-01", "cutoff": "2026-12-08"},
        "records": [
            {"row": 11, "name": "Owner's blank", "master_row": 8, "base_uom": "Kg.",
             "opening": None, "master_opening": None, "master_status": "OPENING_MATCH"},
            {"row": 12, "name": "Zero", "master_row": 9, "base_uom": "Kg.",
             "opening": 0, "master_opening": 0, "master_status": "OPENING_MATCH"},
        ],
    }]}

    sources, rows = statements(bundle)

    assert "'COMPANY'" in sources
    assert "(11,'Owner''s blank',8,'Kg.',null,null,'OPENING_MATCH')" in rows
    assert "(12,'Zero',9,'Kg.',0,0,'OPENING_MATCH')" in rows
    assert sources.endswith("on conflict do nothing;") and rows.endswith("on conflict do nothing;")
