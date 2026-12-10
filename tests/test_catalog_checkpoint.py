from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from catalog_checkpoint import metadata, restore, save
from pipeline import refresh
from test_pipeline import event, query_for


class CheckpointTests(unittest.TestCase):
    def test_cold_restore_and_incremental_revision(self):
        now = datetime(2025, 1, 20, tzinfo=timezone.utc)
        occurred = now - timedelta(days=1)
        with TemporaryDirectory() as workspace:
            root = Path(workspace)
            seed = root / "seed"
            refresh(seed, root / "first/earthquakes.json", now, query_for(event("retain", occurred, 4)))
            checkpoint = root / "backup.zip"
            save(seed / "catalog.db", checkpoint)
            dest = root / "restore/catalog.db"
            restore(checkpoint, dest)
            self.assertEqual(metadata(dest)["through"], metadata(seed / "catalog.db")["through"])
            with self.assertRaises(FileExistsError):
                restore(checkpoint, dest)
            refresh(dest.parent, root / "again/earthquakes.json", now + timedelta(hours=3),
                    query_for(event("retain", occurred, 4.4)))
            with closing(sqlite3.connect(dest)) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM ingestion_runs").fetchone()[0], 2)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM event_revisions").fetchone()[0], 2)
            broken = root / "broken.zip"
            with ZipFile(checkpoint) as source, ZipFile(broken, "w") as target:
                target.writestr("catalog.db", source.read("catalog.db"))
                target.writestr("manifest.json", source.read("manifest.json").replace(b'"schema": 2', b'"schema": 1'))
            invalid = root / "invalid/catalog.db"
            with self.assertRaises(ValueError):
                restore(broken, invalid)
            self.assertFalse(invalid.exists())
