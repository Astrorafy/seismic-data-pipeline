import json
import sqlite3
import unittest
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from extract import CSV_FIELDS, SourceResponse, fetch, parse_csv
from pipeline import COVERAGE, OVERLAP, refresh
from transform import transform
from validate import validate

NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)


def event(event_id, time, magnitude=4):
    return {
        "id": event_id,
        "geometry": {"type": "Point", "coordinates": [120, -3, 34]},
        "properties": {"mag": magnitude, "place": "Test fixture", "time": int(time.timestamp() * 1000),
                       "updated": int(time.timestamp() * 1000)},
    }


def collection(events):
    return {"type": "FeatureCollection", "metadata": {"count": len(events)}, "features": events}


def query_for(*events):
    def query(start, end):
        return responses([item for item in events
                          if start.timestamp() * 1000 <= item["properties"]["time"] <= end.timestamp() * 1000])
    return query


def responses(events, csv_fields=None, exclude_csv=()):
    import csv
    import io

    retrieved = NOW.isoformat()
    payload = collection(events)
    body = json.dumps(payload).encode("utf-8")
    geo = SourceResponse("geojson", "https://earthquake.usgs.gov/test?format=geojson", retrieved, body, payload)
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=sorted(CSV_FIELDS))
    writer.writeheader()
    for item in events:
        if item["id"] in exclude_csv:
            continue
        props = item["properties"]
        longitude, latitude, depth = item["geometry"]["coordinates"]
        row = {"id": item["id"], "time": datetime.fromtimestamp(props["time"] / 1000, timezone.utc).isoformat(),
               "updated": datetime.fromtimestamp(props["updated"] / 1000, timezone.utc).isoformat(),
               "latitude": latitude, "longitude": longitude, "depth": depth, "mag": props["mag"]}
        row.update(csv_fields or {})
        writer.writerow(row)
    encoded = stream.getvalue().encode("utf-8")
    return geo, SourceResponse("csv", "https://earthquake.usgs.gov/test?format=csv", retrieved, encoded, parse_csv(encoded))


class CatalogTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.data = Path(temporary.name) / "data"
        self.snapshot = Path(temporary.name) / "site/earthquakes.json"

    def refresh(self, now, query):
        refresh(self.data, self.snapshot, now, query)
        return json.loads(self.snapshot.read_text(encoding="utf-8"))

    def test_bootstrap_and_inclusive_boundary(self):
        start = NOW - COVERAGE
        result = self.refresh(NOW, query_for(event("boundary", start + OVERLAP),
                                            event("newest", NOW), event("old", start - OVERLAP)))
        self.assertEqual([item["id"] for item in result["events"]], ["newest", "boundary"])
        self.assertEqual(result["coverage_start"], start.isoformat(timespec="milliseconds"))

    def test_incremental_revises_removes_and_retains(self):
        early = event("retain", NOW - timedelta(days=30))
        current = event("revise", NOW - timedelta(hours=2))
        removed = event("remove", NOW - timedelta(hours=2))
        self.refresh(NOW, query_for(early, current, removed))
        later = NOW + timedelta(hours=3)
        source = query_for(event("revise", NOW - timedelta(hours=2), 5.3), event("add", later))
        starts = []

        def query(start, end):
            starts.append(start)
            return source(start, end)

        result = self.refresh(later, query)
        self.assertEqual(starts[0], NOW - OVERLAP)
        self.assertEqual({item["id"]: item["magnitude"] for item in result["events"]},
                         {"retain": 4, "revise": 5.3, "add": 4})

    def test_weekly_reconciliation_prunes_and_corrects_older_events(self):
        expired = event("expires", NOW - COVERAGE + timedelta(days=1))
        old = event("old", NOW - timedelta(days=30))
        self.refresh(NOW, query_for(expired, old))
        result = self.refresh(NOW + timedelta(days=7), query_for(event("old", NOW - timedelta(days=30), 6)))
        self.assertEqual([(item["id"], item["magnitude"]) for item in result["events"]], [("old", 6)])

    def test_partial_fetch_failure_preserves_snapshot_and_database(self):
        self.refresh(NOW, query_for(event("original", NOW)))
        previous = self.snapshot.read_bytes()
        later = NOW + timedelta(hours=4)

        def query(start, end):
            if end == later:
                raise TimeoutError("Test network failure")
            return responses([])

        with self.assertRaises(TimeoutError):
            self.refresh(later, query)
        self.assertEqual(self.snapshot.read_bytes(), previous)
        with closing(sqlite3.connect(self.data / "catalog.db")) as database:
            self.assertEqual(database.execute("SELECT id FROM earthquakes").fetchall(), [("original",)])
            self.assertEqual(database.execute("SELECT through FROM refresh").fetchone()[0],
                             NOW.isoformat(timespec="milliseconds"))


class QualityTests(unittest.TestCase):
    def test_duplicates_and_invalid_coordinates_fail(self):
        record = transform(collection([event("one", NOW)]))[0]
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            validate([record, record])
        with self.assertRaisesRegex(ValueError, "latitude"):
            validate([{**record, "latitude": 91}])

    def test_daily_null_magnitude_is_counted(self):
        records = transform(collection([event("unknown", NOW, None)]))
        self.assertEqual(validate(records), {"records": 1, "missing_magnitudes": 1})

    @patch("extract.time.sleep")
    @patch("extract.shutil.which", return_value="curl")
    @patch("extract.subprocess.check_output", return_value=b'{"type":"FeatureCollection","features":[]}')
    def test_malformed_responses_retry_with_limits(self, run, _which, wait):
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            fetch("https://earthquake.usgs.gov/test")
        self.assertEqual(run.call_count, 3)
        self.assertEqual(wait.call_count, 2)
        args, kwargs = run.call_args
        self.assertIn("-4", args[0])
        self.assertEqual(kwargs["timeout"], 30)
