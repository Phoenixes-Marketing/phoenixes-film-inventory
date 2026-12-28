import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
import build_average_cost as cost


class AverageCostTests(unittest.TestCase):
    def test_zero_falls_back_within_each_product(self):
        rows = {}
        cases = {"A": ([400, 430, 0, 0], 430), "B": ([0, 0], 0),
                 "C": ([550, 0, 560], 560), "D": ([-10, 0], -10)}
        for code, (values, _) in cases.items():
            rows[len(rows) + 1] = {"A": cost.PRODUCT_NAME_LABEL, "B": code}
            for value in values:
                rows[len(rows) + 1] = {"V": value}
        dashboard = {"items": [{"code": code} for code in cases]}
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.xlsx"
            source.touch()
            with patch.object(cost.BASE, "workbook_rows", return_value=(rows, "A1:V20")):
                result = cost.build_average_cost(source, None, dashboard)
                for code, (_, expected) in cases.items():
                    self.assertEqual(result["items"][code]["averageCost"], expected)
                self.assertEqual(result["summary"]["zeroCostCount"], 1)
                self.assertEqual(result["schemaVersion"], 2)
                with self.assertRaises(ValueError):
                    cost.build_average_cost(source, None, {"items": [{"code": "missing"}]})


if __name__ == "__main__":
    unittest.main()
