from openpyxl import Workbook

from scripts.stock_summary_evidence import compare_boundaries, read_summary


def test_preserves_blank_base_units_and_reports_quantity_exceptions(tmp_path):
    path = tmp_path / "stock-summary.xlsx"
    book = Workbook()
    sheet = book.active
    sheet.title = "Stock Summary"
    sheet["A1"] = "SASV"
    sheet["A6"] = sheet["B8"] = "1-Apr-24 to 31-Mar-26"
    sheet["B7"] = "SASV 2025-2026"
    for column in (2, 5, 8, 11):
        sheet.cell(10, column, "Quantity")
    sheet["A11"] = "Carton"
    sheet["F11"] = 5
    sheet["I11"] = 3
    sheet["L11"] = 2
    sheet["A12"] = "Second material"
    sheet["C12"] = 4.5
    sheet["A13"] = "Grand Total"
    book.save(path)

    report = read_summary(path)
    carton, second = report["records"]
    assert report["displayed_period"] == "1-Apr-24 to 31-Mar-26"
    assert carton["opening"] is carton["base_uom"] is None
    assert carton["balance_delta"] == "0"
    assert second["balance_delta"] == "4.5"

    following = {**report, "records": [{**carton, "opening": 2},
                                       {**second, "opening": 4.5}]}
    statuses = {item["name"]: item["status"] for item in compare_boundaries(report, following)}
    assert statuses == {"Carton": "exact_quantity_match", "Second material": "quantity_difference"}
