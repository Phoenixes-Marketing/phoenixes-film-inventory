"""Weekly shipments and per-warehouse history must stay in sync."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from build_shipping_summary import shipment_summary
from refresh_inventory_history import HISTORY, SHIPMENTS, STOCK, read, refresh, write


def report(rows):
    header = {
        3: {"A": "庫存異動明細表"},
        4: {"U": "列印日期：", "W": "2026/12/16"},
        5: {"A": "日期起迄:", "B": "2026年12月05日至2026年12月31日", "U": "頁次", "W": "1/1"},
        6: {"A": "日期", "E": "單別", "G": "數量", "N": "倉庫"},
        7: {"A": "產品名稱:", "B": "A", "U": "卷"},
    }
    for i, (day, kind, warehouse, qty) in enumerate(rows, 8):
        header[i] = {"A": f"2026/12/{day:02}", "E": kind, "N": warehouse, "G": str(qty)}
    with patch("build_shipping_summary.workbook_rows", return_value=(header, "")):
        return shipment_summary(None, {"A"})


class ShipmentTests(unittest.TestCase):
    def test_complete_week_sales_only(self):
        result = report([
            (6, "銷貨", "台北倉", 1), (7, "銷貨", "臺南倉", 1.25),
            (8, "銷貨", "台南倉", 0.5), (13, "銷貨", "高雄倉", 2),
            (9, "銷退", "台南倉", -1), (9, "調撥", "台中倉", 50),
            (10, "銷貨", "退貨倉-台南", 1), (10, "銷貨", "台北倉", 0),
            (14, "銷貨", "台中倉", 1),
        ])
        self.assertEqual(result["weekly"], {"2026-12-07": {"A": 3.75}})
        self.assertEqual(result["byWarehouse"], {"2026-12-07": {"A": {"台南倉": 1.75, "高雄倉": 2}}})

    def test_backfill_and_replace_without_losing_earlier_weeks(self):
        with TemporaryDirectory() as temp:
            app = Path(temp)
            book = app / "report.xlsx"
            book.touch()
            write(app, STOCK, {})
            write(app, HISTORY, {"items": {"A": [], "B": []}})
            old = {"2026-11-30": {"A": 4}, "2026-12-07": {"A": 2, "B": 5}}
            write(app, SHIPMENTS, {"weekly": old, "through": "2026-12-15", "sourceHash": "same"})
            with (patch("refresh_inventory_history.inventory_workbook_signature", return_value=(False, None)),
                  patch("refresh_inventory_history.latest_movement_workbook", return_value=(book, None)),
                  patch("refresh_inventory_history.file_sha256", return_value="same") as fingerprint,
                  patch("refresh_inventory_history.shipment_summary") as build):
                build.return_value = report([(7, "銷貨", "台北倉", 2)])
                self.assertEqual(refresh(book, app), 0)
                self.assertEqual(refresh(book, app), 0)
                build.assert_called_once()
                initial = read(app, SHIPMENTS)
                self.assertEqual(initial["weekly"], old)
                self.assertEqual(initial["byWarehouse"]["2026-12-07"]["A"], {"台北倉": 2})
                fingerprint.return_value = "corrected"
                build.return_value = report([])
                self.assertEqual(refresh(book, app), 0)
                updated = read(app, SHIPMENTS)
                self.assertEqual(updated["weekly"]["2026-11-30"], {"A": 4})
                self.assertEqual(updated["weekly"]["2026-12-07"], {"A": 0, "B": 5})
                self.assertEqual(updated["byWarehouse"]["2026-12-07"]["A"], {})


if __name__ == "__main__":
    unittest.main()
