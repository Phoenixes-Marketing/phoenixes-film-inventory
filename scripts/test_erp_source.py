"""Verify that source selection stays local to the current checkout."""
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import erp_source


class SourceTests(unittest.TestCase):
    def test_local_default_selection_and_missing_folder(self):
        with TemporaryDirectory() as temporary:
            home = Path(temporary)
            root = home / "project"
            reports = home / "匯出 [測試]"
            subprocess.run(["git", "init", "-q", str(root)], check=True)
            with patch.object(erp_source, "ROOT", root), patch.object(Path, "home", return_value=home):
                fallback = erp_source.erp_source()
                self.assertEqual(fallback, home / "封膜庫存ERP")
                self.assertFalse(fallback.exists())
                self.assertTrue(erp_source.erp_source(initialize=True).is_dir())
                reports.mkdir()
                erp_source.save_source(reports)
                with self.assertRaises(SystemExit):
                    erp_source.save_source(home / "missing")
                self.assertEqual(erp_source.erp_source(), reports)
                reports.rename(home / "moved")
                self.assertEqual(erp_source.erp_source(), reports)
                self.assertFalse(erp_source.erp_source().exists())


if __name__ == "__main__":
    unittest.main()
