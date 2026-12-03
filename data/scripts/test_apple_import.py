"""Invented recording metadata; never open a personal export in tests."""
import csv
from pathlib import Path
import tempfile
import unittest

from apple_import import COLUMNS, import_library, isrc


class ImportTests(unittest.TestCase):
    def test_import(self):
        base = [" Étude, I ", "Test Artist", "Suite", "US-ABC-00-12345", "123", "secret", "2", "file"]
        rows = [base, ["E\u0301tude, I", *base[1:]], ["Étude, I (Live)", *base[1:]],
                [*base[:3], "USABC0012346", *base[4:]], [*base[:3],"bad","bad",*base[5:]]]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"sample.csv"
            def run(data):
                with path.open("w", encoding="utf-8-sig", newline="") as f:
                    writer=csv.writer(f)
                    writer.writerows([COLUMNS,*data])
                return import_library(path)
            tracks, raw, stats = run(rows)
            self.assertEqual(len(raw),5)
            self.assertEqual(len(tracks),4)
            self.assertEqual(stats["invalidISRC"],1)
            self.assertEqual(stats["identifierConflicts"],2)
            self.assertNotIn("secret",str(tracks))
            self.assertEqual(isrc("US-ABC-00-12345"),"USABC0012345")
            for t in tracks:
                if t["isrc"]:
                    self.assertIn(t["id"], [r["id"] for r in run(rows[::-1])[0]])
            path.write_text("title,artist\na,b")
            with self.assertRaises(ValueError):
                import_library(path)
