from scripts.reconcile_book_stock import reconcile


def test_book_reconciliation_requires_separate_directions_and_same_cutoff():
    report = {"sha256": "digest", "company": "FY", "displayed_period": "1-Apr-24 to 31-Mar-25",
              "records": [{"row": 11, "opening": 9, "inward": 15, "outward": 12, "closing": 12}]}
    db = {"hash": "digest", "company": "FY", "cutoff_label": "31-Mar-25", "complete": True,
          "rows": [[11, 42, "9", "12", "9", 0]]}
    item, = reconcile(report, db)
    assert item["closing_match"]
    assert item["status"] == "DIRECTION_OR_CLOSING_MISMATCH"
    item, = reconcile(report, dict(db, complete=False))
    assert item["status"] == "CUTOFF_PENDING"
    item, = reconcile(report, dict(db, rows=[[11, 42, "9", "15", "12", 1]]))
    assert item["status"] == "ITEM_STOCK_HOLD"
    item, = reconcile(report, dict(db, rows=[[11, 42, "9", "15", "12", 0]]))
    assert item["status"] == "BOOK_PARITY"
