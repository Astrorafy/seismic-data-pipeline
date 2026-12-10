"""Verify that audited evidence is measured from the warehouse and exports."""

from contextlib import closing
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from methodology_export import build
from pipeline import refresh
from test_pipeline import event, query_for


class MethodologyExportTests(unittest.TestCase):
    def test_warehouse_evidence_and_file_parity(self):
        now = datetime(2025, 1, 20, tzinfo=timezone.utc)
        observation = event("audit-one", now - timedelta(days=1), 3.1)
        with TemporaryDirectory() as folder:
            root = Path(folder)
            db, site = root / "data/catalog.db", root / "site"
            refresh(db.parent, site / "earthquakes.json", now, query_for(observation))
            result = build(db, site)
            self.assertEqual(result["total"], 1)
            self.assertEqual(result["fields"]["id"], 1)
            self.assertEqual(result["fields"]["event_aliases.alias"], 0)
            self.assertEqual(result["fields"]["phase_count"], 0)
            self.assertIsNone(result["tests"])
            self.assertEqual(result["checks"]["integrity"], ["ok"])
            self.assertEqual(result["checks"]["duplicateIds"], 0)
            self.assertEqual(result["checks"]["archiveIssues"], 0)
            self.assertTrue(result["checks"]["dashboardParity"])
            self.assertTrue(result["checks"]["analysisParity"])
            relations = {row["name"]: row for row in result["relations"]}
            self.assertEqual(relations["product_versions"]["rows"], 0)
            self.assertTrue(any(edge["target"] == "origin_solutions" and len(edge["from"]) == 2
                                for edge in relations["magnitude_solutions"]["foreignKeys"]))
            snapshot = site / "earthquakes.json"
            data = json.loads(snapshot.read_bytes())
            data["events"][0]["depth_km"] = 123
            snapshot.write_text(json.dumps(data), encoding="utf-8")
            self.assertFalse(build(db, site)["checks"]["dashboardParity"])
            (site / "analysis/catalog.json").unlink()
            self.assertIsNone(build(db, site)["checks"]["analysisParity"])
            with closing(sqlite3.connect(db)) as connection, connection:
                connection.execute("UPDATE raw_payloads SET gzip_payload=x'ffff'")
            corrupt = build(db, site)
            self.assertEqual(corrupt["checks"]["archiveIssues"], corrupt["checks"]["archiveBodies"])
