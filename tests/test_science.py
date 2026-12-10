import gzip
import hashlib
import json
import sqlite3
import unittest
from contextlib import closing
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from extract import parse_csv
from event_export import event_filename
from load import initialize, upsert
from pipeline import refresh
from science import normalize_window
from test_pipeline import NOW, collection, event, query_for, responses
from transform import transform


class ScientificCatalogTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.data = Path(temporary.name) / "data"
        self.snapshot = Path(temporary.name) / "site/earthquakes.json"

    def test_csv_enrichment_revision_history_and_exact_source_bytes(self):
        sample = event("preferred", NOW - timedelta(hours=1))
        sample["properties"].update(ids=",preferred,alias,", sources=",us,ak,", types=",origin,shakemap,",
                                    title="Test title", felt=0, cdi=2.5, mmi=4, tsunami=0, alert="green")
        pair = responses([sample], {"depthError": "0", "horizontalError": "unknown", "magError": "0.12",
                                    "magNst": "6", "magSource": "ak", "locationSource": "us"})

        def query(start, end):
            return pair if start <= NOW - timedelta(hours=1) <= end else responses([])

        refresh(self.data, self.snapshot, NOW, query)
        snapshot = json.loads(self.snapshot.read_bytes())
        self.assertEqual(snapshot["schema_version"], 1)
        self.assertEqual(set(snapshot["events"][0]), {
            "id", "location", "magnitude", "longitude", "latitude", "depth_km", "timestamp"
        })
        dossier = self.snapshot.parent / "event/data" / event_filename("preferred")
        initial = json.loads(dossier.read_bytes())
        analysis = json.loads((self.snapshot.parent / "analysis/catalog.json").read_bytes())
        analysis_row = dict(zip(analysis["columns"], analysis["rows"][0], strict=True))
        self.assertEqual(analysis_row["id"], "preferred")
        self.assertEqual(analysis_row["felt_reports"], 0)
        self.assertEqual(analysis_row["depth_error_km"], 0)
        self.assertIsNone(analysis_row["horizontal_error_km"])
        self.assertEqual(initial["aliases"], ["alias", "preferred"])
        self.assertEqual(initial["contributors"], ["ak", "us"])
        self.assertEqual(initial["event"]["felt_reports"], 0)
        self.assertEqual(initial["event"]["depth_error_km"], 0)
        self.assertIsNone(initial["event"]["horizontal_error_km"])
        refresh(self.data, self.snapshot, NOW + timedelta(minutes=5), query)

        revised = event("preferred", NOW - timedelta(hours=1), 4.5)
        revised["properties"]["updated"] += 3600000
        refresh(self.data, self.snapshot, NOW + timedelta(minutes=10), query_for(revised))
        updated = json.loads(dossier.read_bytes())
        self.assertEqual([item["magnitude"] for item in updated["revisions"]], [4.5, 4])
        self.assertTrue(updated["event"]["in_rolling_catalog"])
        with closing(sqlite3.connect(self.data / "catalog.db")) as db:
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(db.execute("SELECT COUNT(*) FROM event_revisions").fetchone()[0], 2)
            self.assertEqual(db.execute("SELECT magnitude FROM current_event_details").fetchone()[0], 4.5)
            self.assertEqual(db.execute("""
                SELECT felt_reports, dyfi_max_cdi, shakemap_max_mmi, tsunami_flag, pager_alert, csv_match_state
                FROM event_revisions ORDER BY revision_id LIMIT 1
            """).fetchone(), (0, 2.5, 4, 0, "green", "matched"))
            self.assertEqual(db.execute("""
                SELECT depth_error_km, horizontal_error_km, author_network FROM origin_solutions ORDER BY origin_id LIMIT 1
            """).fetchone(), (0, None, "us"))
            self.assertEqual(db.execute("""
                SELECT magnitude_error, station_count, author_network FROM magnitude_solutions ORDER BY magnitude_id LIMIT 1
            """).fetchone(), (.12, 6, "ak"))
            self.assertEqual(db.execute("SELECT alias FROM event_aliases WHERE alias='alias'").fetchone(), ("alias",))
            self.assertEqual(db.execute("""
                SELECT product_type FROM event_product_types ORDER BY product_type
            """).fetchall(), [("origin",), ("shakemap",)])
            self.assertEqual(db.execute("""
                SELECT contributor FROM event_contributors ORDER BY contributor
            """).fetchall(), [("ak",), ("us",)])
            for source in pair:
                digest = hashlib.sha256(source.body).hexdigest()
                zipped = db.execute("SELECT gzip_payload FROM raw_payloads WHERE sha256=?", (digest,)).fetchone()[0]
                self.assertEqual(gzip.decompress(zipped), source.body)

        refresh(self.data, self.snapshot, NOW + timedelta(days=91), query_for())
        archived = json.loads(dossier.read_bytes())
        self.assertFalse(archived["event"]["in_rolling_catalog"])
        self.assertEqual(len(archived["revisions"]), 2)

    def test_legacy_checkpoint_triggers_full_scientific_backfill(self):
        self.data.mkdir()
        old = event("old", NOW - timedelta(days=40))
        with closing(sqlite3.connect(self.data / "catalog.db")) as db, db:
            initialize(db)
            upsert(db, transform(collection([old])))
            db.execute("CREATE TABLE refresh (singleton INTEGER PRIMARY KEY, through TEXT, reconciled TEXT)")
            db.execute("INSERT INTO refresh VALUES (1, ?, ?)", (NOW.isoformat(), NOW.isoformat()))
        refresh(self.data, self.snapshot, NOW + timedelta(hours=1), query_for(old))
        with closing(sqlite3.connect(self.data / "catalog.db")) as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 2)
            self.assertEqual(db.execute("SELECT id, csv_match_state FROM current_event_details").fetchone(),
                             ("old", "matched"))

    def test_mismatched_and_missing_csv_rows_do_not_supply_uncertainty(self):
        sample = event("one", NOW)
        source = responses([sample], {"updated": (NOW + timedelta(seconds=1)).isoformat(), "depthError": "12"})
        mismatch = normalize_window(*source).events[0]
        self.assertEqual(mismatch["event"]["csv_match_state"], "different_revision")
        self.assertIsNone(mismatch["origin"]["depth_error_km"])
        missing = normalize_window(*responses([sample], exclude_csv=("one",))).events[0]
        self.assertEqual(missing["event"]["csv_match_state"], "missing")
        self.assertIsNone(missing["event"]["felt_reports"])

    def test_rejects_malformed_csv_even_when_geojson_is_valid(self):
        with self.assertRaisesRegex(ValueError, "CSV header"):
            parse_csv(b"id,mag\nabc,4\n")
        sample = event("one", NOW)
        with self.assertRaisesRegex(ValueError, "depthError"):
            normalize_window(*responses([sample], {"depthError": "nan"}))
        with self.assertRaisesRegex(ValueError, "Duplicate USGS CSV ID"):
            normalize_window(responses([sample])[0], responses([sample, sample])[1])

    def test_failed_supplemental_refresh_keeps_last_run_and_export(self):
        existing = event("old", NOW)
        refresh(self.data, self.snapshot, NOW, query_for(existing))
        last = self.snapshot.read_bytes()
        revised = event("old", NOW, 5)

        def query(start, end):
            return (responses([revised], {"depthError": "bad"})
                    if start <= NOW <= end else responses([]))

        with self.assertRaises(ValueError):
            refresh(self.data, self.snapshot, NOW + timedelta(hours=1), query)
        self.assertEqual(self.snapshot.read_bytes(), last)
        with closing(sqlite3.connect(self.data / "catalog.db")) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM ingestion_runs").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM event_revisions").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT magnitude FROM current_event_details").fetchone()[0], 4)
